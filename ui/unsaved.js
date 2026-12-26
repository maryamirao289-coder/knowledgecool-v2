// Count a text export only when it includes every completed round in this thread.
// A summary is useful, but it does not preserve the original conversation.
export function hasUnsavedChat(session, templates = {}) {
  if (
    session.mode === "custom" &&
    session.prompt?.trim() &&
    session.prompt !== templates[session.promptName]
  )
    return true;
  // Text exports never include the original image.
  if (session.image || session.sources?.length) return true;
  if (!session.items.length) return Boolean(session.draft?.trim());
  return session.items.some((t) =>
    Boolean(
      t.draft?.trim() ||
      t.interrupted ||
      !t.messages.length ||
      (t.summary && !t.summaryFile) ||
      !t.savedFile ||
      t.savedTurns !== t.messages.length,
    ),
  );
}

export function needsExitWarning(sessions, preferences) {
  if (preferences.warn_temporary === false) return false;
  return sessions.some((s) =>
    s.pinned
      ? s.items.some((t) => t.interrupted)
      : hasUnsavedChat(s, preferences.custom_prompts),
  );
}
