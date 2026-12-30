"""Jarvis's own value types: the dashboard widgets.

Pure data, no I/O. The agent's types (risk levels, tool calls, the ``RunEvent``
SSE protocol) are the kernel's and live in :mod:`quaerium.agents.types`; what is
here is the lab as the console shows it. Both are mirrored by hand in
``web/src/lib/types.ts``. Change one, change the other.

Checkpoints written before the kernel moved to Quaerium name this module for the
agent types (``jarvis.core.types.ToolCall``); the API lifespan passes it as a
legacy module to the checkpointer, which attaches the kernel types here so those
runs still resume.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field


def _now() -> datetime:
    return datetime.now(timezone.utc)


class NodeStatus(BaseModel):
    name: str
    ready: bool
    version: str = ""
    roles: list[str] = Field(default_factory=list)


class PodStatus(BaseModel):
    namespace: str
    name: str
    phase: str
    ready: str = ""
    restarts: int = 0
    reason: str = ""


class ArgoAppStatus(BaseModel):
    name: str
    sync: str
    """``Synced`` | ``OutOfSync`` | ``Unknown``."""

    health: str
    """``Healthy`` | ``Progressing`` | ``Degraded`` | ``Missing`` | ``Unknown``."""

    revision: str = ""
    repo: str = ""
    path: str = ""
    namespace: str = ""
    """Where the app's workloads live: the destination namespace, else the one most of its resources are in."""


ProblemKind = Literal["node", "pod", "argo", "alert", "event", "gateway", "approval"]


class Problem(BaseModel):
    """One thing on the status page that wants a look, whatever system it came from."""

    id: str
    kind: ProblemKind
    severity: Literal["bad", "warn"]
    title: str
    namespace: str = ""
    name: str = ""
    """The subject: a pod, an ArgoCD app, an alert fingerprint, a run id."""

    detail: str = ""
    since: datetime | None = None
    link: str = ""
    """The console view that shows it, as a URL hash (``#cluster/apps/tickup/logs``)."""

    investigable: bool = True
    """Whether ``/api/status/brief`` can turn it into a chat prompt."""


class StatusCounts(BaseModel):
    nodes: int = 0
    nodes_ready: int = 0
    pods: int = 0
    unhealthy_pods: int = 0
    argo_apps: int = 0
    argo_unhealthy: int = 0
    alerts: int = 0
    approvals: int = 0
    gpu_up: bool | None = None
    """None when there is no GPU host to probe."""


class AppHealth(BaseModel):
    """One app of the lab, reduced to "does it work?". A plate of the mask on the status page."""

    name: str
    namespace: str = ""
    """Empty for the one entry that stands for everything the lab itself runs on."""

    state: Literal["ok", "hurt", "down"] = "ok"
    """``hurt``: something in it is broken but not all of it. ``down``: nothing in it works."""

    pods: int = 0
    pods_ready: int = 0


class SpinePod(BaseModel):
    """One pod of an app: a pair of ribs on the cluster page."""

    name: str
    part: str
    """What it is within its app: ``web`` for ``tickup-web-8c9d7f6b5-zx8vn``."""

    state: Literal["ok", "starting", "bad"] = "ok"
    reason: str = ""
    restarts: int = 0
    memory_bytes: int | None = None
    """None when nobody measures it, or not yet: not the same as using nothing."""

    cpu_milli: int | None = None


class SpineApp(AppHealth):
    """One namespace of the lab: a vertebra on the cluster page."""

    platform: bool = False
    """Part of what the apps stand on, not one of them."""

    since: datetime | None = None
    """When the first of its broken pods stopped being ready."""

    parts: list[SpinePod] = Field(default_factory=list)


class Machine(BaseModel):
    """The nodes together: what they have and what is in use."""

    name: str = ""
    nodes: int = 0
    ready: int = 0
    memory_bytes: int = 0
    memory_used_bytes: int | None = None
    cpu_milli: int = 0
    cpu_used_milli: int | None = None


class ClusterView(BaseModel):
    apps: list[SpineApp] = Field(default_factory=list)
    machine: Machine = Field(default_factory=Machine)
    measured: bool = False
    """Whether Prometheus says what the pods use."""

    errors: dict[str, str] = Field(default_factory=dict)
    fetched_at: datetime = Field(default_factory=_now)


class StatusHour(BaseModel):
    """What the lab was like in one clock hour."""

    start: datetime
    known: bool = False
    """False when Prometheus has nothing for it: no reading is not the same as no trouble."""

    down: dict[str, int] = Field(default_factory=dict)
    """Namespace → minutes in which one of its workloads had fewer replicas than it wants."""


class StatusHistory(BaseModel):
    hours: list[StatusHour] = Field(default_factory=list)
    """The last 24, oldest first; the last one is the current, unfinished hour. Empty without Prometheus."""

    fetched_at: datetime = Field(default_factory=_now)


class StatusView(BaseModel):
    """The answer to "is everything fine?": every problem, worst first."""

    problems: list[Problem] = Field(default_factory=list)
    counts: StatusCounts = Field(default_factory=StatusCounts)
    apps: list[AppHealth] = Field(default_factory=list)
    """Empty when ArgoCD or the cluster did not answer: then nobody knows which apps there are."""

    errors: dict[str, str] = Field(default_factory=dict)
    fetched_at: datetime = Field(default_factory=_now)


__all__ = [
    "ClusterView",
    "Machine",
    "SpineApp",
    "SpinePod",
    "AppHealth",
    "StatusHistory",
    "StatusHour",
    "ArgoAppStatus",
    "NodeStatus",
    "PodStatus",
    "Problem",
    "ProblemKind",
    "StatusCounts",
    "StatusView",
]
