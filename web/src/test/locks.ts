// The one part of the Web Locks API the app uses: callbacks with the same name
// run one after another.
export class LockQueue {
  private readonly last = new Map<string, Promise<unknown>>()

  request<Result>(name: string, callback: () => Promise<Result>): Promise<Result> {
    const turn = (this.last.get(name) ?? Promise.resolve()).then(callback)
    this.last.set(
      name,
      turn.catch(() => undefined),
    )
    return turn
  }
}
