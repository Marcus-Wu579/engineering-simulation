import { WORKSPACE } from './arm-workspace.js';
import { transportIssue } from './workcell.js';

export const LAYOUT = 'rail-rows/3';
export const FLOOR_LAYOUT = 'rail-rows/2';
export const PREVIOUS_LAYOUT = 'rail-rows/1';
export const { area: ROW_AREA, lanes: laneSpecs, dockZ: DOCK_Z, fold: FOLD, toolOffsetX: TOOL_X, pallet: PALLET } = WORKSPACE.flowRows;
export const LANES = laneSpecs.map(({ id, z }) => ({ id, z, drive: z + DOCK_Z, back: z - 2, parking: z - 2.82 }));
export const ZONES = LANES.map(lane => ({ ...ROW_AREA, id: lane.id, outlet: lane.id, z: lane.z + ROW_AREA.z }));
export const zoneOf = id => ZONES.find(zone => zone.id === id);

export function palletIndex(box, position, rotationY) {
  const half = (rotationY === 90 ? box.width : box.length) / 2;
  return PALLET.centers.findIndex(x => Math.abs(position.x - x) + half <= PALLET.length / 2 + .0001);
}

export const BED = .56;
export const DECK = WORKSPACE.handoff.deckHeight;
export const MAIN_X = -6.18;
export const INSPECTION_X = -7.00;
export const INFEED_CAPACITY = 8;
export const INFEED_PITCH = .64;
export const INFEED_FRONT_X = -7.67;
export const INFEED_ROWS = [-8.82, -8.13, -7.44, -6.75];
export const INFEED_TRUNK_START = INFEED_ROWS[0]-.38;
export const EXCEPTION_Z = 5.62;
export const EXCEPTION_CAPACITY = 4;
export const REVIEW_X = -9.19;
// Position 1 is at the manual pickup point; position 4 is next to the main line.
export const REVIEW_PITCH = .70;
export const REVIEW_SLOTS = Array.from({length:EXCEPTION_CAPACITY}, (_, index) => REVIEW_X + index * REVIEW_PITCH);
export const REVIEW_AISLE_X = -9.84;
export const REVIEW_PALLET_X = [-10.59,-9.09];
export const REVIEW_PALLET_Z = [3.62,2.16,.70,-.76,-2.22];
export const LOAD_X = -1.99;
export const CART_LENGTH = 1.63;
export const CART_WIDTH = .66;
export const SLOTS = [.365, -.365];
export const DROP_START = -4.37;
export const DROP_END = LOAD_X - CART_LENGTH / 2 - .025;
export const BRANCH_END = LOAD_X - CART_LENGTH / 2 - .012;
export const BUFFER_REAR = MAIN_X + .79;
export const BUFFER_FRONT = MAIN_X + 1.48;
export const pose = (x, y, z, rotationY = 0) => ({ x, y, z, rotationY });
export const translate = (p, x, z) => ({ ...p, x: p.x + x, z: p.z + z });
export const parkingPose = (lane, index) => pose([LOAD_X, LOAD_X + 2.06][index], 0, lane.parking);

export function branchHeight(x) {
  const fraction = Math.max(0, Math.min(1, (x - DROP_START) / (DROP_END - DROP_START)));
  return BED + (DECK - BED) * fraction;
}

export function cartonOnBranch(x, length, z) {
  const left = x - length / 2, right = x + length / 2;
  const slope = (branchHeight(right) - branchHeight(left)) / length;
  const support = [left, right, DROP_START, DROP_END].filter(p => p >= left && p <= right);
  const y = Math.max(...support.map(p => branchHeight(p) - slope * (p - x)));
  return { ...pose(x, y, z), pitch: Math.atan(slope) };
}

export function admits(box) {
  return !transportIssue(box);
}
