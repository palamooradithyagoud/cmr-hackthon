from typing import List, Literal, Optional
from pydantic import BaseModel, Field

ConditionGrade = Literal[
    "EXCELLENT",
    "GOOD",
    "FAIR",
    "DAMAGED_REPAIRABLE",
    "SEVERELY_DAMAGED",
    "UNKNOWN",
]

HazardCategory = Literal[
    "NONE",
    "LITHIUM_BATTERY",
    "ELECTRICAL",
    "CHEMICAL",
    "SHARP_GLASS_OR_METAL",
    "PRESSURIZED",
    "E_WASTE",
]

CircularPathway = Literal[
    "REPAIR",
    "REUSE",
    "REFURBISH",
    "RESELL",
    "DONATE",
    "EXCHANGE",
    "REMANUFACTURE",
    "RECYCLE",
    "RESPONSIBLE_DISPOSAL",
]


class DetectedObject(BaseModel):
    name: str
    category: str
    estimatedQuantity: int = Field(default=1, ge=1)
    materials: List[str] = Field(min_length=1)
    visibleDamage: List[str] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0)


class MultimodalAnalysis(BaseModel):
    summary: str
    objects: List[DetectedObject] = Field(min_length=1)
    primaryMaterials: List[str] = Field(min_length=1)
    conditionGrade: ConditionGrade
    conditionRationale: str
    detectedFacts: List[str] = Field(min_length=1)
    assumptionsAndEstimates: List[str] = Field(default_factory=list)
    hazardFlags: List[HazardCategory] = Field(default_factory=lambda: ["NONE"])
    safetyNotice: Optional[str] = None
    clarifyingQuestions: List[str] = Field(default_factory=list, max_length=4)
    overallConfidence: float = Field(ge=0.0, le=1.0)


class MediaInput(BaseModel):
    filename: Optional[str] = None
    mimeType: str
    base64Data: str


class CreateInvestigationRequest(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    quantity: int = Field(default=1, ge=1, le=10000)
    media: List[MediaInput] = Field(default_factory=list, max_length=5)


class ClarifyAnswer(BaseModel):
    question: str
    answer: str


class ClarifyRequest(BaseModel):
    answers: List[ClarifyAnswer] = Field(min_length=1)


class ApproveActionRequest(BaseModel):
    actionType: str
    label: str
