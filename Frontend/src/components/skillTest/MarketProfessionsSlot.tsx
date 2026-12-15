/**
 * Free diagnostic, goal step - the place for the list of "professions the market asks for" (two groups: most in demand now / in demand in the
 * future, see components/market/MarketProfessions.tsx). A tap on a profession calls `onPick` with its name; SkillTestFlow puts it into the goal
 * field and starts the diagnostic, exactly as if the visitor had typed it and pressed Start. The block renders nothing until the market list has
 * published professions. The `data-slot` attribute is the stable marker tests look for.
 */
import MarketProfessions from '../market/MarketProfessions';

interface Props {
  onPick: (goal: string) => void;
  /** True while a diagnostic is being prepared. */
  disabled: boolean;
}

export default function MarketProfessionsSlot({ onPick, disabled }: Props) {
  return (
    <div data-slot="market-professions">
      <MarketProfessions onPick={(goal) => onPick(goal)} disabled={disabled} />
    </div>
  );
}
