/** What we ask the mailbox. Only headers, sender, a message id and a date: never general content. */
export interface MailboxQuery {
  header?: { name: string; value: string };
  from?: string;
  /** Text that must appear in the message. Used with a sender filter to find bounces of our own messages. */
  contains?: string;
  since?: Date;
}
export interface RawMessage {
  /** The message's own Message-ID header. */
  messageId: string | null;
  from: string;
  headers: Record<string, string>;
  text: string;
}
/** A small read-only view of the inbox. Tests use a fake. */
export interface MailboxClient {
  search(query: MailboxQuery): Promise<number[]>;
  /** Called only for messages that a search matched. */
  fetch(uid: number): Promise<RawMessage | null>;
  close(): Promise<void>;
}
