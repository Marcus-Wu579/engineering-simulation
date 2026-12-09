"""Geometry helpers reused from Stocking/warehouse_packing.py."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Placement:
    parcel_id: str
    x: int
    y: int
    z: int
    dx: int
    dy: int
    dz: int
    support_ratio: float

    @property
    def volume(self) -> int:
        return self.dx * self.dy * self.dz


class SpatialIndex:
    def __init__(self, cell_size: int = 2000):
        self.cell_size = cell_size
        self.cells: dict[tuple[int, int, int], list[Placement]] = {}

    def _cell_range(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        return (
            range(x1 // self.cell_size, (x2 - 1) // self.cell_size + 1),
            range(y1 // self.cell_size, (y2 - 1) // self.cell_size + 1),
            range(max(0, z1) // self.cell_size, (max(0, z2 - 1)) // self.cell_size + 1),
        )

    def add(self, item: Placement) -> None:
        xs, ys, zs = self._cell_range(
            item.x, item.y, item.z, item.x + item.dx, item.y + item.dy, item.z + item.dz
        )
        for ix in xs:
            for iy in ys:
                for iz in zs:
                    self.cells.setdefault((ix, iy, iz), []).append(item)

    def query(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int) -> list[Placement]:
        if x1 >= x2 or y1 >= y2 or z1 >= z2:
            return []
        xs, ys, zs = self._cell_range(x1, y1, z1, x2, y2, z2)
        found: dict[str, Placement] = {}
        for ix in xs:
            for iy in ys:
                for iz in zs:
                    for item in self.cells.get((ix, iy, iz), ()):
                        found[item.parcel_id] = item
        return list(found.values())


def horizontal_overlap(a: Placement, x: int, y: int, dx: int, dy: int) -> bool:
    return a.x < x + dx and x < a.x + a.dx and a.y < y + dy and y < a.y + a.dy


def rectangle_union_area(rectangles: list[tuple[int, int, int, int]]) -> int:
    if not rectangles:
        return 0
    xs = sorted({v for rect in rectangles for v in (rect[0], rect[2])})
    area = 0
    for left, right in zip(xs, xs[1:]):
        intervals = [
            (rect[1], rect[3])
            for rect in rectangles
            if rect[0] < right and rect[2] > left
        ]
        if not intervals:
            continue
        intervals.sort()
        covered = 0
        start, end = intervals[0]
        for next_start, next_end in intervals[1:]:
            if next_start <= end:
                end = max(end, next_end)
            else:
                covered += end - start
                start, end = next_start, next_end
        area += (right - left) * (covered + end - start)
    return area


def support_details(
    index: SpatialIndex,
    x: int,
    y: int,
    z: int,
    dx: int,
    dy: int,
) -> tuple[float, bool]:
    if z == 0:
        return 1.0, True
    nearby = index.query(x, y, max(0, z - 1), x + dx, y + dy, z + 1)
    rectangles = []
    center_supported = False
    for item in nearby:
        if item.z + item.dz != z:
            continue
        x1, y1 = max(x, item.x), max(y, item.y)
        x2, y2 = min(x + dx, item.x + item.dx), min(y + dy, item.y + item.dy)
        if x1 < x2 and y1 < y2:
            rectangles.append((x1, y1, x2, y2))
            if item.x * 2 <= 2 * x + dx <= (item.x + item.dx) * 2 and item.y * 2 <= 2 * y + dy <= (item.y + item.dy) * 2:
                center_supported = True
    return rectangle_union_area(rectangles) / (dx * dy), center_supported
