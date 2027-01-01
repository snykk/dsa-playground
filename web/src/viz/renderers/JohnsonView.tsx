import type { Role } from '../core/types';
import { useScrollStop } from '../ui/hooks/useScrollStop';
import '../ui/roles.css';
import { SYM } from '../ui/symbols';
import { GraphView, type GraphState } from './GraphView';
import './JohnsonView.css';

export interface JohnsonCell {
  /** Empty for a number that is not known yet. */
  text: string;
  role?: Role;
}

export interface JohnsonState {
  /** The graph, with the potentials or the distances of a run of Dijkstra as badges. */
  graph: GraphState;
  /** The vertices, in the order of the columns and rows. */
  names: string[];
  h: JohnsonCell[];
  /** The distances of the run on screen, by the new weights. */
  shifted: JohnsonCell[];
  dist: JohnsonCell[][];
  /** The row of the matrix that the run on screen fills. */
  source?: number;
}

function Row({ head, cells, current }: { head: string; cells: JohnsonCell[]; current?: boolean }) {
  return (
    <tr>
      <th scope="row" className={current ? 'role-active' : undefined}>
        {head}
      </th>
      {cells.map((c, i) => (
        <td key={i} className={`${c.role ? `role-${c.role}` : ''}${c.text === '' ? ' jn-unknown' : ''}`}>
          {c.text === '' ? SYM.middot : c.text}
        </td>
      ))}
    </tr>
  );
}

/**
 * Organism: Johnson's algorithm. GraphView draws the graph as it is; beside it (under it on a
 * phone) one table has a column per vertex, with the potential h and the distance d' of the
 * current run above the matrix, so the three numbers of dist = d' - h[s] + h[t] are in sight.
 * The table has all its rows from the first frame on, so the picture keeps one size.
 */
export function JohnsonView({ state }: { state: JohnsonState }) {
  const tableRef = useScrollStop<HTMLDivElement>();
  return (
    <div className="jn-view">
      <div className="jn-graph">
        <GraphView state={state.graph} />
      </div>
      <div className="jn-side" ref={tableRef}>
        <table className="jn-table" aria-label="Potentials and distance matrix">
          <thead>
            <tr>
              <td className="jn-blank" />
              {state.names.map((id) => (
                <th key={id} scope="col">
                  {id}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <Row head="h" cells={state.h} />
            <Row head="d'" cells={state.shifted} />
          </tbody>
          <tbody>
            <tr>
              <th className="jn-title" scope="rowgroup" colSpan={state.names.length + 1}>
                dist: from the row to the column
              </th>
            </tr>
            {state.dist.map((cells, s) => (
              <Row key={state.names[s]} head={state.names[s]} cells={cells} current={s === state.source} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
