import { Component, type ReactNode } from "react";

import { isChefError, markChefError } from "./plugin-errors";

type Failure = { readonly cause: unknown };

export class OverrideBoundary extends Component<
  { fallback: ReactNode; onFailure(cause: unknown): void; children: ReactNode },
  { failure: Failure | null }
> {
  override state: { failure: Failure | null } = { failure: null };

  static getDerivedStateFromError(cause: unknown) {
    return { failure: { cause } };
  }

  override componentDidCatch(cause: unknown) {
    if (!isChefError(cause)) this.props.onFailure(cause);
  }

  override render() {
    const { failure } = this.state;

    if (failure && isChefError(failure.cause)) throw failure.cause;

    return failure ? this.props.fallback : this.props.children;
  }
}

export class OriginalBoundary extends Component<
  { children: ReactNode },
  { failure: Failure | null }
> {
  override state: { failure: Failure | null } = { failure: null };

  static getDerivedStateFromError(cause: unknown) {
    return { failure: { cause } };
  }

  override render() {
    const { failure } = this.state;

    if (!failure) return this.props.children;
    markChefError(failure.cause);

    throw failure.cause;
  }
}
