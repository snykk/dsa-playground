import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import { Strips, type StripData } from '../ui/molecules/Strip';
import '../ui/roles.css';
import { SYM } from '../ui/symbols';
import './Grid.css';

export interface GridState {
  corner?: string;
  rowHeaders: string[];
  colHeaders: string[];
  cells: Array<Array<number | string | null>>;
  /** Roles keyed by "row,col". */
  roles: Record<string, Role>;
  strips?: StripData[];
}

/** Organism: a table of values (DP tables, distance matrices) with role-highlighted cells. */
export function Grid({ state }: { state: GridState }) {
  const scrollRef = useScrollStop<HTMLDivElement>();
  return (
    <div>
      <div className="dp-wrap" ref={scrollRef}>
        <table className="dp-table">
          <thead>
            <tr>
              {/* A header must name something: an empty corner or header is a plain cell (axe: empty-table-header). */}
              {state.corner ? <th scope="col">{state.corner}</th> : <td className="blank" />}
              {state.colHeaders.map((h, c) =>
                h ? (
                  <th key={c} scope="col">
                    {h}
                  </th>
                ) : (
                  <td key={c} className="blank" />
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {state.cells.map((row, r) => (
              <tr key={r}>
                {state.rowHeaders[r] ? <th scope="row">{state.rowHeaders[r]}</th> : <td className="blank" />}
                {row.map((v, c) => {
                  const role = state.roles[`${r},${c}`];
                  return (
                    <td key={c} className={`${role ? `role-${role}` : ''}${v === null ? ' empty' : ''}`}>
                      {v ?? SYM.middot}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Strips strips={state.strips} />
    </div>
  );
}
