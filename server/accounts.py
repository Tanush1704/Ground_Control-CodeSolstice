"""Same-origin authentication independent of the public simulator APIs."""

import hashlib
import re
import secrets
import time
from dataclasses import dataclass
from typing import Annotated
from urllib.parse import urlsplit

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints, field_validator, model_validator

from .account_store import (
    PROFILE_NAME_LIMIT, AccountMobility, AccountRepository, DuplicateAccount, JourneySummary,
    ProfileCollection, ProfileNotFound, SQLiteAccounts,
)
from .building_api import building_scope
from .buildings import Id
from .mall_graph import building
from .settings import account_database_path, account_origin, account_proxy_origin

router = APIRouter(prefix="/api/account", tags=["accounts"])
SESSION_SECONDS = 7 * 86400
ATTEMPT_WINDOW = 900
PASSWORDS = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1, type=Type.ID)
DUMMY_HASH = PASSWORDS.hash(secrets.token_urlsafe(32))
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
EMAIL_PATTERN = re.compile(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}")


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def clock() -> int:
    return int(time.time())


def repository() -> AccountRepository:
    return SQLiteAccounts(account_database_path())


Store = Annotated[AccountRepository, Depends(repository)]


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=254)
    password: SecretStr = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        email = value.strip().lower()
        local, _, _ = email.partition("@")
        if not EMAIL_PATTERN.fullmatch(email) or len(local) > 64 or local.startswith(".") or local.endswith(".") or ".." in local:
            raise ValueError("Enter a valid email address")
        return email


class Registration(Credentials):
    password: SecretStr = Field(min_length=12, max_length=128)


def origin_for(request: Request) -> str:
    parsed = urlsplit(str(request.url))
    candidate = f"{parsed.scheme}://{parsed.netloc}"
    try:
        configured = account_origin()
        proxy = account_proxy_origin()
    except ValueError:
        raise HTTPException(503, "Account origin is misconfigured") from None
    if configured:
        if candidate not in {configured, proxy}:
            raise HTTPException(403, "Open the application at its configured account origin")
        return configured
    elif parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise HTTPException(403, "Account access requires a configured HTTPS origin")
    return candidate


def same_origin(request: Request) -> None:
    if (request.headers.get("origin") != origin_for(request)
            or request.headers.get("x-groundcontrol-request") != "account"
            or request.headers.get("sec-fetch-site") not in (None, "same-origin")):
        raise HTTPException(403, "Request origin could not be verified")


def cookie_name(request: Request) -> str:
    return "__Host-groundcontrol-session" if origin_for(request).startswith("https:") else "groundcontrol-local-session"


def raw_session(request: Request) -> str | None:
    token = request.cookies.get(cookie_name(request), "")
    return token if TOKEN_PATTERN.fullmatch(token) else None


def csrf_token(token: str) -> str:
    return digest("groundcontrol-account-csrf:" + token)


@dataclass(frozen=True)
class Session:
    account_id: int
    email: str
    expires_at: int
    token: str

    def public(self):
        return {"email": self.email, "expires_at": self.expires_at, "csrf_token": csrf_token(self.token)}


def current_session(request: Request, store: Store) -> Session:
    token = raw_session(request)
    account = store.account_for_session(digest(token), clock()) if token else None
    if not account:
        raise HTTPException(401, "Sign in to access your account")
    return Session(*account, token)


Current = Annotated[Session, Depends(current_session)]


def verify_session_token(token: str, session: Session) -> None:
    if not secrets.compare_digest(token.encode(), csrf_token(session.token).encode()):
        raise HTTPException(403, "Session verification failed. Reload the page and try again")


def protected_write(request: Request, session: Current) -> Session:
    same_origin(request)
    verify_session_token(request.headers.get("x-csrf-token", ""), session)
    return session


WriteSession = Annotated[Session, Depends(protected_write)]


def throttle(store: AccountRepository, request: Request, email: str, action: str, now: int) -> None:
    address = request.client.host if request.client else "unknown"
    buckets = ((f"{action}:ip:{digest(address)}", 30 if action == "login" else 10),
               (f"{action}:email:{digest(email)}", 8))
    if not store.allow_attempt(buckets, now, ATTEMPT_WINDOW):
        raise HTTPException(429, "Too many attempts. Try again later", headers={"Retry-After": str(ATTEMPT_WINDOW)})


def set_session(response: Response, request: Request, token: str) -> None:
    response.set_cookie(cookie_name(request), token, max_age=SESSION_SECONDS, httponly=True,
                        secure=origin_for(request).startswith("https:"), samesite="lax", path="/")


@router.post("/register", status_code=201, dependencies=[Depends(same_origin)])
def register(payload: Registration, request: Request, response: Response, store: Store):
    now = clock()
    throttle(store, request, payload.email, "register", now)
    token = secrets.token_urlsafe(32)
    old = raw_session(request)
    try:
        account = store.register(payload.email, PASSWORDS.hash(payload.password.get_secret_value()),
                                 digest(token), now + SESSION_SECONDS, now, digest(old) if old else None)
    except DuplicateAccount:
        raise HTTPException(409, "Could not register with this address. Try signing in") from None
    set_session(response, request, token)
    return Session(account, payload.email, now + SESSION_SECONDS, token).public()


@router.post("/login", dependencies=[Depends(same_origin)])
def login(payload: Credentials, request: Request, response: Response, store: Store):
    now = clock()
    throttle(store, request, payload.email, "login", now)
    found = store.credentials(payload.email)
    try:
        PASSWORDS.verify(found[1] if found else DUMMY_HASH, payload.password.get_secret_value())
    except (VerificationError, InvalidHashError):
        raise HTTPException(401, "Email or password is incorrect") from None
    if not found:
        raise HTTPException(401, "Email or password is incorrect")
    token = secrets.token_urlsafe(32)
    old = raw_session(request)
    store.start_session(found[0], digest(token), now + SESSION_SECONDS, now, digest(old) if old else None)
    set_session(response, request, token)
    return Session(found[0], payload.email, now + SESSION_SECONDS, token).public()


@router.get("/session")
def session_details(session: Current):
    return session.public()


@router.post("/logout", status_code=204)
def logout(request: Request, session: WriteSession, store: Store):
    store.revoke(digest(session.token))
    response = Response(status_code=204)
    response.delete_cookie(cookie_name(request), path="/", httponly=True,
                           secure=origin_for(request).startswith("https:"), samesite="lax")
    return response


@router.get("/profile")
def get_profile(request: Request, session: Current, store: Store) -> AccountMobility | None:
    # The editor binds its reads to the session it opened with, even if another tab
    # later replaces the browser's session cookie. Cookie-only API clients still work.
    if (token := request.headers.get("x-csrf-token")) is not None:
        verify_session_token(token, session)
    return store.profile(session.account_id)


@router.put("/profile")
def put_profile(profile: AccountMobility, session: WriteSession, store: Store) -> AccountMobility:
    store.save_profile(session.account_id, profile)
    return profile


@router.delete("/profile", status_code=204)
def delete_profile(session: WriteSession, store: Store):
    store.clear_profile_data(session.account_id)
    return Response(status_code=204)


ProfileId = Annotated[int, Path(gt=0, le=2**53 - 1)]
ProfileName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=PROFILE_NAME_LIMIT)]


class ProfileFields(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: ProfileName | None = None
    mobility: AccountMobility | None = None

    @field_validator("name")
    @classmethod
    def readable_name(cls, name: str | None) -> str | None:
        if name is not None and not name.isprintable():
            raise ValueError("Use printable characters in the profile name")
        return name


class NewProfile(ProfileFields):
    name: ProfileName
    mobility: AccountMobility


class ProfileUpdate(ProfileFields):
    @model_validator(mode="after")
    def has_change(self):
        if self.name is None and self.mobility is None:
            raise ValueError("Provide a name or mobility settings")
        return self


@router.get("/profiles")
def list_profiles(request: Request, session: Current, store: Store) -> ProfileCollection:
    verify_session_token(request.headers.get("x-csrf-token", ""), session)
    return store.profiles(session.account_id)


@router.post("/profiles", status_code=201)
def create_profile(payload: NewProfile, session: WriteSession, store: Store) -> ProfileCollection:
    return store.create_profile(session.account_id, payload.name, payload.mobility)


@router.patch("/profiles/{profile_id}")
def update_profile(profile_id: ProfileId, payload: ProfileUpdate, session: WriteSession, store: Store) -> ProfileCollection:
    return store.update_profile(session.account_id, profile_id, payload.name, payload.mobility)


@router.post("/profiles/{profile_id}/duplicate", status_code=201)
def duplicate_profile(profile_id: ProfileId, session: WriteSession, store: Store) -> ProfileCollection:
    return store.duplicate_profile(session.account_id, profile_id)


@router.put("/profiles/{profile_id}/active")
def activate_profile(profile_id: ProfileId, session: WriteSession, store: Store) -> ProfileCollection:
    return store.activate_profile(session.account_id, profile_id)


@router.delete("/profiles/{profile_id}")
def remove_profile(profile_id: ProfileId, session: WriteSession, store: Store) -> ProfileCollection:
    return store.remove_profile(session.account_id, profile_id)


@router.delete("/profiles")
def clear_profiles_and_journeys(session: WriteSession, store: Store) -> ProfileCollection:
    store.clear_profile_data(session.account_id)
    return ProfileCollection(profiles=[], active_id=None)


class JourneyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: Id
    end: Id


@router.get("/journeys")
def journeys(request: Request, session: Current, store: Store) -> list[JourneySummary]:
    verify_session_token(request.headers.get("x-csrf-token", ""), session)
    return store.journeys(session.account_id)


@router.post("/journeys", dependencies=[Depends(building_scope)])
def remember_journey(payload: JourneyInput, session: WriteSession, store: Store) -> list[JourneySummary]:
    site = building()
    if payload.start not in site.nodes or payload.end not in site.destinations or payload.start == payload.end:
        raise HTTPException(422, "Choose two different places in this building")
    store.remember(session.account_id, JourneySummary(
        building_id=site.id, building_name=site.layout["name"], start=payload.start, end=payload.end,
        origin=site.landmarks.get(payload.start) or site.nodes[payload.start].get("label") or payload.start,
        destination=site.nodes[payload.end]["label"],
    ))
    return store.journeys(session.account_id)


@router.delete("/journeys", status_code=204)
def clear_journeys(session: WriteSession, store: Store):
    store.clear_journeys(session.account_id)
    return Response(status_code=204)
