"""Functional mobility only. Dimensions are metres and ramp limits are percent."""

from pathlib import Path
from typing import Literal
import json

from pydantic import BaseModel, ConfigDict, Field


Preset = Literal["wheelchair", "powered", "scooter", "elderly", "crutches", "pedestrian"]
Surface = Literal["tile", "rubber", "metal"]


class HardConstraints(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    width: float = Field(gt=0, le=3)
    length: float = Field(gt=0, le=4)
    passage: float = Field(gt=0, le=4)
    turning: float = Field(gt=0, le=5)
    slope: float = Field(ge=0, le=100)
    step: float = Field(ge=0, le=1)
    stairs: bool
    surfaces: list[Surface] = Field(max_length=3)
    doors: Literal["any", "automatic_or_open"]


class Endurance(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    max_distance: float | None = Field(default=None, ge=1, le=5000)
    speed: float = Field(default=1.1, ge=0.1, le=4)
    rest_seconds: int = Field(default=30, ge=1, le=1800)
    rest_requirement: Literal["any_seat", "back_and_arms", "aid_space"] = "any_seat"


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    avoid_ramps: bool = False
    avoid_manual_doors: bool = False
    avoid_turns: bool = False
    avoid_elevators: bool = False
    prefer_seating: bool = False


class Mobility(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preset: Preset
    hard: HardConstraints
    preferences: Preferences = Field(default_factory=Preferences)
    endurance: Endurance = Field(default_factory=Endurance)


PRESETS = {
    item["id"]: Mobility(preset=item["id"], hard=item["hard"], preferences=item["preferences"], endurance=item["endurance"])
    for item in json.loads((Path(__file__).resolve().parents[1] / "data" / "mobility-presets.json").read_text())
}
