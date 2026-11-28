/**
 * The open sections after an `ionChange` reached the accordion group, or undefined when the
 * event came from a control inside a section (segment, select, toggle): those events bubble up
 * to the group and must not close the sections.
 */
export function openSectionsFrom(event: {
  target: EventTarget | null;
  currentTarget: EventTarget | null;
  detail: { value?: string | string[] | null };
}): string[] | undefined {
  if (event.target !== event.currentTarget) return undefined;
  return [event.detail.value].flat().filter((id): id is string => Boolean(id));
}
