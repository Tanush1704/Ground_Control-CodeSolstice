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


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    avoid_ramps: bool = False
    avoid_manual_doors: bool = False
    avoid_turns: bool = False
    avoid_elevators: bool = False


class Mobility(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preset: Preset
    hard: HardConstraints
    preferences: Preferences = Field(default_factory=Preferences)


PRESETS = {
    item["id"]: Mobility(preset=item["id"], hard=item["hard"], preferences=item["preferences"])
    for item in json.loads((Path(__file__).resolve().parents[1] / "data" / "mobility-presets.json").read_text())
}
