import { Vector3 } from 'three';

// A short Verlet cable: gravity gives slack its shape, and distance constraints
// preserve each link's length. The heavier end carries the magnet and load.
export class CraneRope {
  readonly points = Array.from({ length: 9 }, () => new Vector3());
  private readonly previous = this.points.map(p => p.clone());
  private readonly lastAnchor = new Vector3();
  readonly velocity = new Vector3();
  length = 0;

  get end() { return this.points[this.points.length - 1]; }

  reset(anchor: Vector3, length: number) {
    this.length = length; this.lastAnchor.copy(anchor); this.velocity.set(0, 0, 0);
    for (let i = 0; i < this.points.length; i++) {
      this.points[i].copy(anchor).add(new Vector3(0, -length * i / (this.points.length - 1), 0));
      this.previous[i].copy(this.points[i]);
    }
  }

  step(anchor: Vector3, length: number, dt: number, loaded: boolean, settling: boolean) {
    if (dt <= 0 || !this.length) { this.reset(anchor, length); return; }
    const before = this.end.clone(); const start = this.lastAnchor.clone();
    const oldLength = this.length; const substeps = 3; const h = dt / substeps;
    const anchorStep = anchor.clone().sub(start).divideScalar(substeps);
    const damping = Math.exp(-(settling ? 7 : 5) * h);
    const delta = new Vector3(); const saved = new Vector3();
    const weights = this.points.map((_, i) => i === 0 ? 0 : i === this.points.length - 1 ? (loaded ? .035 : .05) : 1);
    for (let substep = 1; substep <= substeps; substep++) {
      const pin = start.clone().lerp(anchor, substep / substeps);
      const segmentLength = (oldLength + (length - oldLength) * substep / substeps) / (this.points.length - 1);
      for (let i = 1; i < this.points.length; i++) {
        const point = this.points[i]; saved.copy(point);
        delta.copy(point).sub(this.previous[i]).sub(anchorStep).multiplyScalar(damping).add(anchorStep);
        point.add(delta); point.y -= 12 * h * h;
        if (i === this.points.length - 1) {
          // A gentle anti-sway guide keeps automated transfers accurate. It
          // applies acceleration rather than moving or clamping the payload.
          const gain = settling ? 64 : 52;
          point.x += (pin.x - point.x) * gain * h * h;
          point.z += (pin.z - point.z) * gain * h * h;
        }
        this.previous[i].copy(saved);
      }
      this.points[0].copy(pin);
      for (let iteration = 0; iteration < 48; iteration++) {
        for (let i = 1; i < this.points.length; i++) {
          const a = this.points[i - 1]; const b = this.points[i]; delta.copy(b).sub(a);
          const distance = delta.length(); if (distance < .000001) continue;
          delta.multiplyScalar((distance - segmentLength) / distance / (weights[i - 1] + weights[i]));
          a.addScaledVector(delta, weights[i - 1]); b.addScaledVector(delta, -weights[i]);
        }
      }
    }
    this.velocity.copy(this.end).sub(before).divideScalar(dt);
    this.length = length; this.lastAnchor.copy(anchor);
  }
}
