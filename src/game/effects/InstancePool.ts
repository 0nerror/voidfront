import {
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
} from 'three';

/**
 * Fixed-capacity pool backed by instanced attributes. Live items stay packed at the front
 * (swap-remove), so the GPU only ever sees `count` instances and nothing allocates in flight.
 */
export class InstancePool<T extends object> {
  readonly geometry = new InstancedBufferGeometry();
  readonly items: T[];
  count = 0;
  private readonly attributes = new Map<string, InstancedBufferAttribute>();

  constructor(
    base: BufferGeometry,
    readonly capacity: number,
    layout: Record<string, number>,
    create: () => T,
  ) {
    this.geometry.index = base.index;
    for (const [name, attribute] of Object.entries(base.attributes)) this.geometry.setAttribute(name, attribute);
    for (const [name, size] of Object.entries(layout)) {
      const attribute = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      attribute.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, attribute);
      this.attributes.set(name, attribute);
    }
    this.items = Array.from({ length: capacity }, create);
    this.geometry.instanceCount = 0;
  }

  /** Next free item to fill in, or null when the pool is saturated. */
  spawn(): T | null {
    if (this.count >= this.capacity) return null;
    return this.items[this.count++]!;
  }

  /** Step every live item; return false from `step` to retire it. */
  update(step: (item: T) => boolean): void {
    for (let i = 0; i < this.count; ) {
      const item = this.items[i]!;
      if (step(item)) {
        i++;
        continue;
      }
      this.count--;
      this.items[i] = this.items[this.count]!;
      this.items[this.count] = item;
    }
  }

  /** Copy live items to the GPU. `write` receives the raw arrays keyed by attribute name. */
  upload(write: (item: T, index: number, arrays: Record<string, Float32Array>) => void): void {
    const arrays: Record<string, Float32Array> = {};
    for (const [name, a] of this.attributes) arrays[name] = a.array as Float32Array;
    for (let i = 0; i < this.count; i++) write(this.items[i]!, i, arrays);
    for (const a of this.attributes.values()) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      if (this.count > 0) a.needsUpdate = true;
    }
    this.geometry.instanceCount = this.count;
  }

  clear(): void {
    this.count = 0;
    this.geometry.instanceCount = 0;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
