"""Static equilibrium of axis-aligned rigid boxes under vertical gravity.

Contact coordinates use the caller's length units. Loads are expressed as kg
of weight-equivalent force, so the constant gravitational acceleration cancels.
Geometry/collision, allowed orientations, and motion checks belong to the caller.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from heapq import heappop, heappush
from itertools import count
from math import isfinite

DEFAULT_DENSITY = 160.0
_LOAD_TOL = 1e-8
_ZERO = (0.0, 0.0, 0.0)


@dataclass(frozen=True)
class _Box:
    key: str
    x: float
    y: float
    z: float
    dx: float
    dy: float
    dz: float
    weight: float
    max_load: float | None
    contacts: tuple

    @property
    def own(self):
        return (self.weight, self.weight * (self.x + self.dx / 2),
                self.weight * (self.y + self.dy / 2))

    @property
    def footprint(self):
        return (self.x, self.y, self.x + self.dx, self.y + self.dy)


def _add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _inside(rect, x, y):
    x1, y1, x2, y2 = rect
    # A relative tolerance in the local contact dimensions, not world position.
    tol = 1e-10 * max(x2 - x1, y2 - y1)
    return x1 - tol <= x <= x2 + tol and y1 - tol <= y <= y2 + tol


def _cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _hull(points):
    points = sorted(points)
    def half(seq):
        out = []
        for p in seq:
            while len(out) >= 2 and _cross(out[-2], out[-1], p) <= 0:
                out.pop()
            out.append(p)
        return out
    return half(points)[:-1] + half(reversed(points))[:-1]


def _split(box, total):
    """Return a feasible local reaction distribution or None; magnitudes are nonnegative."""
    weight, mx, my = total
    x, y = mx / weight, my / weight
    if box.z == 0:
        return {} if _inside(box.footprint, x, y) else None
    for key, *rect in box.contacts:
        if _inside(rect, x, y):
            return {key: total}
    if len(box.contacts) < 2:
        return None
    # A point in the contact hull is a convex combination of up to three corners.
    owners = {}
    for key, x1, y1, x2, y2 in box.contacts:
        for u in (x1, x2):
            for v in (y1, y2):
                owners.setdefault((u, v), key)
    hull = _hull(owners)
    for j in range(1, len(hull) - 1):
        a, b, c = hull[0], hull[j], hull[j + 1]
        area = _cross(a, b, c)
        alpha = _cross(b, c, (x, y)) / area
        beta = _cross(c, a, (x, y)) / area
        gamma = 1 - alpha - beta
        if min(alpha, beta, gamma) < 0:
            continue
        reactions = {}
        for corner, fraction in ((a, alpha), (b, beta), (c, gamma)):
            part = weight * fraction
            key = owners[corner]
            reactions[key] = _add(reactions.get(key, _ZERO),
                                  (part, part * corner[0], part * corner[1]))
        return reactions
    return None


def _intersect(a, b):
    return max(a.x, b.x), max(a.y, b.y), min(a.x + a.dx, b.x + b.dx), min(a.y + a.dy, b.y + b.dy)


def _linear_certificate(boxes):
    """Construct a fresh equilibrium LP, with local coordinates for moment rows."""
    from scipy.optimize import linprog
    from scipy.sparse import coo_matrix

    if not boxes:
        return {}, {}
    ids = {b.key: i for i, b in enumerate(boxes)}
    rows, cols, values = [], [], []
    cap_rows, cap_cols = [], []
    cap_indices = {b.key: i for i, b in enumerate(b for b in boxes if b.max_load is not None)}
    columns = []
    rhs = []
    for i, box in enumerate(boxes):
        rhs.extend((box.weight, 0., 0.))
        contacts = box.contacts if box.z else ((None, *box.footprint),)
        for lower, x1, y1, x2, y2 in contacts:
            for x in (x1, x2):
                for y in (y1, y2):
                    col = len(columns)
                    columns.append((box.key, lower, x, y))
                    for j, sign in ((i, 1), (ids.get(lower), -1)):
                        if j is None:
                            continue
                        body = boxes[j]
                        for axis, coef in enumerate((1, (x - body.x) / body.dx - .5,
                                                    (y - body.y) / body.dy - .5)):
                            rows.append(3 * j + axis)
                            cols.append(col)
                            values.append(sign * coef)
                    if lower in cap_indices:
                        cap_rows.append(cap_indices[lower])
                        cap_cols.append(col)
    if not columns:
        return None
    matrix = coo_matrix((values, (rows, cols)), shape=(len(rhs), len(columns))).tocsr()
    caps = coo_matrix(([1.] * len(cap_rows), (cap_rows, cap_cols)),
                      shape=(len(cap_indices), len(columns))).tocsr() if cap_indices else None
    solution = linprog([0.] * len(columns), A_eq=matrix, b_eq=rhs, A_ub=caps,
                       b_ub=[boxes[ids[k]].max_load for k in cap_indices] if cap_indices else None,
                       bounds=(0, None), method="highs",
                       options={"primal_feasibility_tolerance": 1e-9,
                                "dual_feasibility_tolerance": 1e-9})
    if not solution.success:
        return None
    carried = {b.key: _ZERO for b in boxes}
    outgoing = {b.key: {} for b in boxes}
    for (upper, lower, x, y), force in zip(columns, solution.x):
        if lower is None or force <= 0:
            continue
        reaction = (force, force * x, force * y)
        outgoing[upper][lower] = _add(outgoing[upper].get(lower, _ZERO), reaction)
        carried[lower] = _add(carried[lower], reaction)
    return carried, outgoing


class StabilityState:
    """Incremental static checks; trial and rejected placements leave no changes."""

    def __init__(self, units_per_m: float):
        if not isfinite(units_per_m) or units_per_m <= 0:
            raise ValueError("units_per_m must be positive and finite")
        self.units_per_m = units_per_m
        self._boxes = {}
        self._above = {}
        self._carried = {}
        self._outgoing = {}

    def clone(self):
        clone = StabilityState(self.units_per_m)
        # Values are immutable, or replaced wholesale when a candidate commits.
        for name in ("_boxes", "_above", "_carried", "_outgoing"):
            setattr(clone, name, getattr(self, name).copy())
        return clone

    def _local_certificate(self, box):
        pending = [(-box.z, 0, box.key)]
        enqueued = {box.key}
        sequence = count(1)
        carried = {box.key: _ZERO}
        outgoing = {}
        while pending:
            _, _, key = heappop(pending)
            body = box if key == box.key else self._boxes[key]
            load = carried[key]
            if body.max_load is not None and load[0] > body.max_load + _LOAD_TOL:
                return None
            reactions = _split(body, _add(body.own, load))
            if reactions is None:
                return None
            outgoing[key] = reactions
            previous = self._outgoing.get(key, {})
            for lower in previous.keys() | reactions.keys():
                delta = _sub(reactions.get(lower, _ZERO), previous.get(lower, _ZERO))
                if delta == _ZERO:
                    continue
                carried[lower] = _add(carried.get(lower, self._carried[lower]), delta)
                if lower not in enqueued:
                    heappush(pending, (-self._boxes[lower].z, next(sequence), lower))
                    enqueued.add(lower)
        return carried, outgoing

    def _component(self, box):
        pending = [key for key, *_ in box.contacts]
        keys = set()
        while pending:
            key = pending.pop()
            if key in keys:
                continue
            keys.add(key)
            pending.extend(self._above.get(key, ()))
            pending.extend(contact[0] for contact in self._boxes[key].contacts)
        return [box] + [self._boxes[key] for key in keys]

    def try_box(self, key, x, y, z, dx, dy, dz, contacts, weight=None, max_load=None, commit=False):
        """Check one placement. Contacts are (lower_id, x1, y1, x2, y2) rectangles.

        Weight and maximum load are kg. Missing weights use DEFAULT_DENSITY.
        A missing load rating omits that upper-bound constraint.
        """
        if key is None or key in self._boxes:
            return False
        if not all(isfinite(v) for v in (x, y, z, dx, dy, dz)) or z < 0 or min(dx, dy, dz) <= 0:
            return False
        if weight is None:
            weight = DEFAULT_DENSITY * (dx / self.units_per_m) * (dy / self.units_per_m) * (dz / self.units_per_m)
        if not isfinite(weight) or weight <= 0 or (max_load is not None and (not isfinite(max_load) or max_load < 0)):
            return False
        contacts = tuple(tuple(contact) for contact in contacts)
        if (z > 0) != bool(contacts):
            return False
        box = _Box(key, x, y, z, dx, dy, dz, weight, max_load, contacts)
        seen = set()
        for lower, x1, y1, x2, y2 in contacts:
            base = self._boxes.get(lower)
            if base is None or lower in seen or base.z + base.dz != z:
                return False
            left, front, right, back = _intersect(box, base)
            if not (left <= x1 < x2 <= right and front <= y1 < y2 <= back):
                return False
            seen.add(lower)

        certificate = self._local_certificate(box)
        if certificate is None:
            # With only single supports, every resultant is determined by equilibrium.
            # Otherwise a different force distribution can rescue the local attempt.
            component = self._component(box)
            if not any(len(b.contacts) > 1 for b in component):
                return False
            certificate = _linear_certificate(component)
            if certificate is None:
                return False
        if commit:
            self._boxes[key] = box
            for lower in seen:
                self._above[lower] = self._above.get(lower, ()) + (key,)
            carried, outgoing = certificate
            self._carried.update(carried)
            self._outgoing.update(outgoing)
        return True

    def verify(self):
        """Rebuild contact geometry and check equilibrium independently of cached forces."""
        tops = {}
        boxes = []
        for box in sorted(self._boxes.values(), key=lambda b: b.z):
            contacts = []
            if box.z:
                for base in tops.get(box.z, ()):
                    x1, y1, x2, y2 = _intersect(box, base)
                    if x1 < x2 and y1 < y2:
                        contacts.append((base.key, x1, y1, x2, y2))
                if not contacts:
                    return False
            boxes.append(replace(box, contacts=tuple(contacts)))
            tops.setdefault(box.z + box.dz, []).append(box)
        if any(len(b.contacts) > 1 for b in boxes):
            return _linear_certificate(boxes) is not None

        loads = {}
        for box in reversed(boxes):
            load = loads.get(box.key, _ZERO)
            if box.max_load is not None and load[0] > box.max_load + _LOAD_TOL:
                return False
            force, mx, my = total = _add(box.own, load)
            rect = box.contacts[0][1:] if box.contacts else box.footprint
            if not _inside(rect, mx / force, my / force):
                return False
            if box.contacts:
                lower = box.contacts[0][0]
                loads[lower] = _add(loads.get(lower, _ZERO), total)
        return True
