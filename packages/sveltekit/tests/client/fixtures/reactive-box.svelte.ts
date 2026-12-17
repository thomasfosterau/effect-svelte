/** A `$state` cell for tests that need a reactive source outside a component. */
export interface ReactiveBox<A> {
  value: A;
}

/** A {@link ReactiveBox} holding `initial`. */
export function reactiveBox<A>(initial: A): ReactiveBox<A> {
  let value = $state.raw(initial);
  return {
    get value() {
      return value;
    },
    set value(next: A) {
      value = next;
    },
  };
}
