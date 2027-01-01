import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import '../ui/roles.css';
import { SYM } from '../ui/symbols';
import './HungarianView.css';

export interface HungarianCell {
  cost: string;
  /** cost - u - v; empty while the row waits. */
  reduced: string;
  /** The reduced cost is 0. */
  zero: boolean;
  /** done: the row has this column. */
  role?: Role;
}

export interface HungarianLine {
  name: string;
  /** Empty while the row waits. */
  potential: string;
  role?: Role;
  potentialRole?: Role;
}

export interface HungarianState {
  rows: HungarianLine[];
  cols: HungarianLine[];
  /** The names of the potentials beside the rows and above the columns: u and v, or v and u. */
  symbols: [string, string];
  cells: HungarianCell[][];
  /** One per column; empty between two searches. */
  slack: Array<{ text: string; role?: Role }>;
  /** The row of the tree that a column's slack comes from. */
  from: Array<{ text: string }>;
  total: { label: string; text: string };
  potentials: { label: string; text: string };
  /** The longest texts of total and potentials in the whole run: they hold the room. */
  widest: [string, string];
}

const roleClass = (role: Role | undefined) => (role ? ` role-${role}` : '');
const shown = (text: string) => (text === '' ? SYM.middot : text);

function Sum({ label, text, widest }: { label: string; text: string; widest: string }) {
  return (
    <div className="hun-sum">
      <dt>{label}</dt>
      <dd>
        <span>{text}</span>
        <span className="hun-room" aria-hidden="true">
          {widest}
        </span>
      </dd>
    </div>
  );
}

/**
 * Organism: the Hungarian algorithm on one table. A cell shows its cost and, smaller, what is left of
 * it after the potentials at its row and its column are taken off; a dashed cell has nothing left.
 * Under each column stand its slack and the row of the tree that the slack comes from. All parts are
 * there from the first frame on, so the picture keeps one size.
 */
export function HungarianView({ state }: { state: HungarianState }) {
  const scrollRef = useScrollStop<HTMLDivElement>();
  const [rowSymbol, colSymbol] = state.symbols;
  return (
    <div className="hun-view">
      <div className="hun-scroll" ref={scrollRef}>
        <table className="hun-table" aria-label="Costs, potentials and reduced costs">
          <thead>
            <tr>
              <td className="hun-blank" />
              <th scope="col">{rowSymbol}</th>
              {state.cols.map((c) => (
                <th key={c.name} scope="col" className={`hun-name${roleClass(c.role)}`}>
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{colSymbol}</th>
              <td className="hun-blank" />
              {state.cols.map((c) => (
                <td key={c.name} className={`hun-potential${roleClass(c.potentialRole)}`}>
                  {c.potential}
                </td>
              ))}
            </tr>
          </tbody>
          <tbody>
            {state.rows.map((r, i) => (
              <tr key={r.name}>
                <th scope="row" className={`hun-name${roleClass(r.role)}`}>
                  {r.name}
                </th>
                <td className={`hun-potential${roleClass(r.potentialRole)}${r.potential === '' ? ' hun-unknown' : ''}`}>{shown(r.potential)}</td>
                {state.cells[i].map((c, j) => (
                  <td key={j} className={`hun-cell${c.zero ? ' hun-zero' : ''}${roleClass(c.role)}`}>
                    <span className="hun-cost">{c.cost}</span>
                    <span className="hun-reduced">{shown(c.reduced)}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tbody>
            <tr>
              <th scope="row">slack</th>
              <td className="hun-blank" />
              {state.slack.map((s, j) => (
                <td key={j} className={`hun-slack${roleClass(s.role)}${s.text === '' ? ' hun-unknown' : ''}`}>
                  {shown(s.text)}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">from</th>
              <td className="hun-blank" />
              {state.from.map((s, j) => (
                <td key={j} className={`hun-slack${s.text === '' ? ' hun-unknown' : ''}`}>
                  {shown(s.text)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <dl className="hun-sums">
        <Sum {...state.total} widest={state.widest[0]} />
        <Sum {...state.potentials} widest={state.widest[1]} />
      </dl>
    </div>
  );
}
