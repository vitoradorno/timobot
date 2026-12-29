import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** o que aparece no lugar do pedaço que quebrou */
  reserva: ReactNode;
}

/** Um pedaço da tela que quebra não leva o resto junto. */
export class Barreira extends Component<Props, { quebrou: boolean }> {
  state = { quebrou: false };

  static getDerivedStateFromError() {
    return { quebrou: true };
  }

  componentDidCatch(erro: unknown, info: ErrorInfo) {
    console.error("Um pedaço da tela quebrou:", erro, info.componentStack);
  }

  render() {
    return this.state.quebrou ? this.props.reserva : this.props.children;
  }
}
