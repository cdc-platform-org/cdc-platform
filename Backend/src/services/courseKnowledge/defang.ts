/**
 * Course knowledge - making untrusted text safe to place INSIDE an XML-style data block of a prompt.
 * Exports: defangMarkup.
 *
 * Prompts fence untrusted text in <source ...>...</source> (collected web pages) and <knowledge>...</knowledge> (stored items). A page or an item that
 * itself contains "</source>" or "</knowledge>" could close the fence early and make what follows read like instructions. Replacing the angle brackets
 * with their single-quote look-alikes keeps the text readable for the model, but it can never close or open a block. Length is untouched.
 */

const LEFT = String.fromCharCode(0x2039); // single left-pointing angle quotation mark
const RIGHT = String.fromCharCode(0x203a); // single right-pointing angle quotation mark

export function defangMarkup(text: string): string {
  return text.replace(/</g, LEFT).replace(/>/g, RIGHT);
}
