/**
 * Free diagnostic, goal step - an EMPTY, marked place for the list of "professions the market asks for".
 * That list arrives in the next stage of the smart Aia flow from the market-intelligence API; nothing is fetched or drawn here yet.
 * Contract for that stage: replace the body with the list and call a goal setter prop with the chosen profession's name (it becomes the
 * goal field's text, exactly as if the visitor had typed it). The `data-slot` attribute is the stable marker tests and the next stage look for.
 */
export default function MarketProfessionsSlot() {
  return <div data-slot="market-professions" />;
}
