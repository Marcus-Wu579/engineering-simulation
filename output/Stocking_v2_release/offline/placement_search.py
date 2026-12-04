"""Exact vertical-placement queries and bounded repair for the offline solver."""
from __future__ import annotations

import math
from pathlib import Path
import sys
from collections.abc import Iterator

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


class Surface:
    """Aligned boxes cover complete cells. Other inputs use continuous rectangles."""

    def __init__(self, warehouse, parcels, index, aligned=True):
        self.width, self.depth, self.height = warehouse
        self.index = index
        self.step = math.gcd(self.width, self.depth)
        for parcel in parcels:
            self.step = math.gcd(self.step, parcel.length, parcel.width, parcel.height)
        cells = self.width // self.step * (self.depth // self.step)
        self.grid = None
        if aligned and cells <= 1_000_000 and max(warehouse) < 2 ** 30:
            self.grid = np.zeros((self.width // self.step, self.depth // self.step), dtype=np.int32)

    def add(self, box):
        self.index.add(box)
        if self.grid is not None:
            s = self.step
            self.grid[box.x//s:(box.x+box.dx)//s, box.y//s:(box.y+box.dy)//s] = box.z+box.dz

    def contacts(self, box):
        if not box.z:
            return []
        contacts = []
        for old in self.index.query(box.x, box.y, box.z-1, box.x+box.dx, box.y+box.dy, box.z+1):
            if old.z+old.dz != box.z:
                continue
            a,b = max(box.x,old.x), max(box.y,old.y)
            c,d = min(box.x+box.dx,old.x+old.dx), min(box.y+box.dy,old.y+old.dy)
            if a<c and b<d:
                contacts.append((old.parcel_id,a,b,c,d))
        return contacts

    def exact_options(self, parcel, candidates, used, minimum, centered, placement, support_details):
        options = []
        for x,y in candidates:
            for dx,dy,dz in parcel.rotations:
                if x+dx>self.width or y+dy>self.depth:
                    continue
                z = max((old.z+old.dz for old in self.index.query(x,y,0,x+dx,y+dy,self.height)
                         if x<old.x+old.dx and old.x<x+dx and y<old.y+old.dy and old.y<y+dy),default=0)
                if z+dz>self.height:
                    continue
                support, center = support_details(self.index,x,y,z,dx,dy)
                if support<minimum or (centered and not center):
                    continue
                bounds = max(used[0],x+dx),max(used[1],y+dy),max(used[2],z+dz)
                score = math.prod(bounds),bounds[2],z,-support,x+y,y,x,dz
                options.append((score,placement(parcel.parcel_id,x,y,z,dx,dy,dz,support),bounds))
        return sorted(options,key=lambda op:op[0])

    def grid_options(self, parcel, candidates, used, minimum, placement) -> Iterator:
        # In a feasible placement a highest cell MUST touch the centre. Its
        # height is known from at most four cells, even on cell boundaries.
        g, s = self.grid, self.step
        if not candidates:
            return
        xy = np.asarray(list(candidates),dtype=np.int64)
        dims = np.asarray(parcel.rotations,dtype=np.int64)
        ix, ir = np.nonzero((xy[:,0,None]+dims[:,0] <= self.width)
                            & (xy[:,1,None]+dims[:,1] <= self.depth))
        if not ix.size:
            return
        x,y = xy[ix].T
        dx,dy,dz = dims[ir].T
        x0,y0 = x//s,y//s
        x1,y1 = (x+dx)//s-1,(y+dy)//s-1
        cx0,cy0 = (x0+x1)//2,(y0+y1)//2
        cx1,cy1 = (x0+x1+1)//2,(y0+y1+1)//2
        z = np.maximum.reduce((g[cx0,cy0],g[cx0,cy1],g[cx1,cy0],g[cx1,cy1]))
        valid = z+dz <= self.height
        for a,b in ((x0,y0),(x1,y0),(x0,y1),(x1,y1),(cx0,y0),(cx0,y1),(x0,cy0),(x1,cy0)):
            valid &= g[a,b] <= z
        subset = np.flatnonzero(valid)
        if not subset.size:
            return
        nx,ny,nz = np.maximum(used[0],x+dx),np.maximum(used[1],y+dy),np.maximum(used[2],z+dz)
        # For extraordinarily large warehouses, preserve Python's unbounded products.
        volume = (nx.astype(object) if self.width*self.depth*self.height >= 2**63 else nx)*ny*nz
        order = np.lexsort(tuple(col[subset] for col in (ir,dz,x,y,x+y,z,nz,volume)))
        prefix = None
        choices = []
        for j in subset[order]:
            group = volume[j],nz[j],z[j]
            if group != prefix and choices:
                yield from sorted(choices,key=lambda v:v[0])
                choices.clear()
            prefix = group
            region = g[x0[j]:x1[j]+1,y0[j]:y1[j]+1]
            top = int(z[j])
            if region.max() > top:
                continue
            support = float(np.count_nonzero(region==top))/region.size if top else 1.
            if support<minimum:
                continue
            px,py,pdx,pdy,pdz = map(int,(x[j],y[j],dx[j],dy[j],dz[j]))
            bounds = int(nx[j]),int(ny[j]),int(nz[j])
            score = int(group[0]),bounds[2],top,-support,px+py,py,px,pdz
            choices.append((score,placement(parcel.parcel_id,px,py,top,pdx,pdy,pdz,support),bounds))
            if support==1. and len(choices)==1:
                # Lexsort already ordered the remaining tiebreakers. No lower
                # support can improve on this fully supported option.
                yield choices.pop()
        yield from sorted(choices,key=lambda v:v[0])


def run_packer(packer, parcels, mode, api):
    """First preserve the incumbent's search policy; repair dead ends with a local branch."""
    if mode not in {"parity","fast-only","stable","complete"}:
        raise ValueError(f"Unknown solver mode: {mode}")
    physical = mode in {"stable","complete"}
    if physical:
        from stability import StabilityState
    Placement, PackingResult, SpatialIndex, support_details = api
    warehouse = packer.warehouse

    def attempt(prefix, use_frontier=False, alternative_at=None, skip=0):
        surface = Surface(warehouse,parcels,SpatialIndex())
        state = StabilityState(1000) if physical else None
        used = (0,0,0)
        placements = []
        candidates = {(0,0)}
        for i,parcel in enumerate(parcels):
            if i<len(prefix):
                box = prefix[i]
                bounds = max(used[0],box.x+box.dx),max(used[1],box.y+box.dy),max(used[2],box.z+box.dz)
            else:
                if surface.grid is not None and packer.require_center_support:
                    options = surface.grid_options(parcel,candidates,used,packer.min_support,Placement)
                else:
                    options = surface.exact_options(parcel,candidates,used,packer.min_support,
                                                    packer.require_center_support,Placement,support_details)
                box = None
                skip_left = skip if i==alternative_at else 0
                for _,candidate,bounds in options:
                    if state is not None and not state.try_box(
                            candidate.parcel_id,candidate.x,candidate.y,candidate.z,
                            candidate.dx,candidate.dy,candidate.dz,surface.contacts(candidate),
                            weight=parcel.weight,max_load=parcel.max_load):
                        continue
                    if skip_left:
                        skip_left -= 1
                        continue
                    box = candidate
                    break
                if box is None:
                    return None,placements
            if state is not None:
                ok = state.try_box(box.parcel_id,box.x,box.y,box.z,box.dx,box.dy,box.dz,
                                   surface.contacts(box),weight=parcel.weight,max_load=parcel.max_load,commit=True)
                if not ok:
                    raise RuntimeError("Physical feasibility changed during placement")
            surface.add(box)
            placements.append(box)
            used = bounds
            x,y,dx,dy = box.x,box.y,box.dx,box.dy
            for p in ((x+dx,y),(x,y+dy),(x+dx,y+dy)):
                if p[0]<warehouse[0] and p[1]<warehouse[1]:
                    candidates.add(p)
            if use_frontier and box.z+box.dz==warehouse[2]:
                # Every future footprint anchored inside this rectangle hits
                # the ceiling. Discard exactly these permanently dead points.
                candidates = {p for p in candidates if not (x<=p[0]<x+dx and y<=p[1]<y+dy)}
            if len(candidates)>packer.candidate_limit:
                candidates = set(sorted(candidates,key=lambda p:(p[0]+p[1],p[1],p[0]))[:packer.candidate_limit])
        return PackingResult(placements,*used),placements

    result, partial = attempt([])
    if result is not None or mode != "complete":
        return result
    result,partial = attempt([],use_frontier=True)
    if result is not None:
        return result
    # Branch on the most recent two committed placements; earlier boxes are
    # frozen. Each retry explores one of two alternative poses at that depth.
    for depth in range(len(partial)-1,max(-1,len(partial)-3),-1):
        for rank in (1,2):
            result,_ = attempt(partial[:depth],True,depth,rank)
            if result is not None:
                return result
    return None
