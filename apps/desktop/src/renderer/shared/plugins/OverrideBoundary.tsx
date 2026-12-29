import { Component, type ReactNode } from "react";

import { isChefError, markChefError } from "./plugin-errors";

type Failure = { readonly cause: unknown };

export class OverrideBoundary extends Component<
  {
    contained?: boolean;
    fallback: ReactNode;
    onFailure(cause: unknown): void;
    children: ReactNode;
  },
  { failure: Failure | null }
> {
  override state: { failure: Failure | null } = { failure: null };

  static getDerivedStateFromError(cause: unknown) {
    return { failure: { cause } };
  }

  override componentDidCatch(cause: unknown) {
    if (this.props.contained || !isChefError(cause)) this.props.onFailure(cause);
  }

  override componentDidUpdate(previous: { onFailure(cause: unknown): void }) {
    if (this.props.contained && this.state.failure && previous.onFailure !== this.props.onFailure)
      this.setState({ failure: null });
  }

  override render() {
    const { failure } = this.state;

    if (failure && !this.props.contained && isChefError(failure.cause)) throw failure.cause;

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
