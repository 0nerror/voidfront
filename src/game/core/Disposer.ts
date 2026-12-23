export interface Disposable {
  dispose(): void;
}

/** Collects GPU-owning objects so every system can release exactly what it created. */
export class Disposer implements Disposable {
  private items: Disposable[] = [];

  add<T extends Disposable>(item: T): T {
    this.items.push(item);
    return item;
  }

  dispose(): void {
    for (const item of this.items.reverse()) item.dispose();
    this.items = [];
  }
}
