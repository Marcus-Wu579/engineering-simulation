import WORKSPACE from '../workcell-motion.json' with {type: 'json'};

export { WORKSPACE };

export const READY_TCP = {x: 5, y: 1.14, z: .88, rotationY: 0};

export function solveArmPose(tcp) {
  const { shoulder, links: [upper, lower], minWristDistance, reserve, toolHeight } = WORKSPACE;
  const wrist = {x: tcp.x, y: tcp.y + toolHeight, z: tcp.z};
  const dx = wrist.x - shoulder.x, dy = wrist.y - shoulder.y, dz = wrist.z - shoulder.z;
  const radius = Math.hypot(dx, dz);
  const distance = Math.hypot(radius, dy);
  if (distance < minWristDistance - 1e-9 || distance > upper + lower - reserve + 1e-9) return null;
  const along = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance);
  const bend = Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
  const outward = radius ? dx / radius : 1;
  const across = radius ? dz / radius : 0;
  return {
    wrist,
    elbow: {
      x: shoulder.x + dx * along / distance - outward * dy * bend / distance,
      y: shoulder.y + dy * along / distance + radius * bend / distance,
      z: shoulder.z + dz * along / distance - across * dy * bend / distance,
    },
  };
}

export function reachableLeg(from, to) {
  const {shoulder, toolHeight} = WORKSPACE;
  const a = {x:from.x-shoulder.x, y:from.y+toolHeight-shoulder.y, z:from.z-shoulder.z};
  const v = {x:to.x-from.x, y:to.y-from.y, z:to.z-from.z};
  const norm = v.x*v.x + v.y*v.y + v.z*v.z;
  const t = norm ? Math.min(1, Math.max(0, -(a.x*v.x + a.y*v.y + a.z*v.z) / norm)) : 0;
  const nearest = {x:from.x + v.x*t, y:from.y + v.y*t, z:from.z + v.z*t};
  return !!(solveArmPose(from) && solveArmPose(to) && solveArmPose(nearest));
}

