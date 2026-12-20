export interface StartVoiceCallRequest {
  conversationId: string;
  callType: 'DIRECT_VOICE' | 'GROUP_VOICE';
  title: string;
}

type Listener = (req: StartVoiceCallRequest) => void;

const listeners = new Set<Listener>();

export function subscribeStartVoiceCall(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function triggerStartVoiceCall(req: StartVoiceCallRequest): void {
  for (const fn of listeners) {
    fn(req);
  }
}
