import { Component, type ReactNode } from 'react';

/** Se algo quebrar na interface, mostra o erro e um botão de recarregar — nunca uma tela preta. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[elo] a interface quebrou:', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <p className="label">sinal perdido</p>
        <h1 className="display">Algo quebrou aqui.</h1>
        <p>A conversa e a voz continuam no servidor — recarregar a janela costuma resolver.</p>
        <pre className="crash-detail">{String(this.state.error?.message || this.state.error)}</pre>
        <button className="btn btn-primary btn-md" onClick={() => location.reload()}>
          <span className="btn-text">Recarregar</span>
        </button>
      </div>
    );
  }
}
