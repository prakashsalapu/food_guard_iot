export function isCancelAction(title: string): boolean {
  return /^(?:cancel(?:\s|$)|confirm cancellation(?:\s|$)|cancell?ing(?:\s|…|\.\.\.|$))/i.test(title);
}
