/**
 * P0's `Reply` grew into the engine's transport-neutral `UiMessage` (03 §3): plain text, spoilers, coloured,
 * disabled and step-token buttons, silent and protected sends. These names stay for the code that answers one user.
 */
export type {UiButton as ReplyButton, UiMessage as Reply} from '@boardless/engine';
