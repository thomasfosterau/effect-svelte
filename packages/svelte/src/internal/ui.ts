import type * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import { interruptFiber, runFork, type RuntimeLike } from "./run.js";

/** What {@link startMount} reports while a mount is live. */
export interface MountHandlers<Root, E> {
  /** The mount finished and its root is live. */
  readonly onRoot: (root: Root) => void;
  /** The mount failed, or was interrupted (an interrupt-only cause). */
  readonly onFailure: (cause: Cause.Cause<E>) => void;
}

/**
 * Runs `mount` (an `effect/ui` mount, which needs a `Scope`) on `runtime` in
 * a scope of its own and keeps it open until the returned function is
 * called. Stopping interrupts the fiber, which closes the scope and with it
 * the mounted tree: its Commands, Subscriptions and provided Layers.
 */
export const startMount = <Root, E, R>(
  runtime: RuntimeLike<R>,
  mount: Effect.Effect<Root, E, R | Scope.Scope>,
  handlers: MountHandlers<Root, E>,
): (() => void) => {
  const program = Effect.scopedWith((scope) =>
    Effect.updateContext(mount, (context: Context.Context<R>) =>
      Context.add(context, Scope.Scope, scope),
    ).pipe(
      Effect.tap((root) => Effect.sync(() => handlers.onRoot(root))),
      Effect.andThen(Effect.never),
    ),
  ).pipe(Effect.tapCause((cause) => Effect.sync(() => handlers.onFailure(cause))));
  const fiber = runFork(runtime)(program);
  return () => interruptFiber(fiber);
};

/**
 * The latest props of a mounted root, and when they reach it. The root takes
 * the props it was mounted with; a change made while it was still mounting
 * is handed to it once it is live, and later changes as they happen.
 */
export interface PropsSync<Props, Root> {
  /** Records `props` as the latest, and hands them to a live root. */
  readonly set: (props: Props) => void;
  /** The latest props: what the next mount starts with. */
  readonly latest: () => Props;
  /** A root mounted with `mountedWith` is live. */
  readonly attach: (root: Root, mountedWith: Props) => void;
  /** The root has gone: changes wait for the next one. */
  readonly detach: () => void;
}

/** Makes a {@link PropsSync} over `setProps`, starting from `initial`. */
export const syncProps = <Props, Root>(
  initial: Props,
  setProps: (root: Root, props: Props) => void,
): PropsSync<Props, Root> => {
  let latest = initial;
  let live: Option.Option<Root> = Option.none();
  return {
    set: (props) => {
      latest = props;
      if (Option.isSome(live)) setProps(live.value, props);
    },
    latest: () => latest,
    attach: (root, mountedWith) => {
      live = Option.some(root);
      if (latest !== mountedWith) setProps(root, latest);
    },
    detach: () => {
      live = Option.none();
    },
  };
};
