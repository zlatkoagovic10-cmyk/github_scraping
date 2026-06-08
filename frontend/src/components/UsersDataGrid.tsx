"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgGridReact } from "ag-grid-react";
import type { AgGridReact as AgGridReactType } from "ag-grid-react";
import {
  AllCommunityModule,
  type ColumnVisibleEvent,
  type GridApi,
  type GridReadyEvent,
  type SelectionChangedEvent,
} from "ag-grid-community";
import { AgGridProvider } from "ag-grid-react";
import { githubUsersGridTheme } from "@/lib/ag-grid-theme";
import {
  GITHUB_USER_COLUMN_DEFS,
  GITHUB_USER_DEFAULT_COL_DEF,
} from "@/lib/ag-grid-columns";
import { getAllGridColumnIds } from "@/lib/ag-grid-column-groups";
import { buildCountrySummaryRows } from "@/lib/ag-grid-summary";
import { gridCellRenderers } from "@/components/ag-grid/cell-renderers";
import ColumnsToolPanel from "@/components/ag-grid/ColumnsToolPanel";
import type { GitHubUser } from "@/lib/types";
import type { ColDef } from "ag-grid-community";

const modules = [AllCommunityModule];
const COLUMN_STATE_KEY = "githubUsersGrid.columnState.v1";
const DEFAULT_VISIBLE = new Set(getAllGridColumnIds());

type UsersDataGridProps = {
  rowData: GitHubUser[];
  loading?: boolean;
  quickFilterText?: string;
  onQuickFilterChange?: (value: string) => void;
  totalLoaded?: number;
  totalAvailable?: number;
};

export default function UsersDataGrid({
  rowData,
  loading = false,
  quickFilterText = "",
  onQuickFilterChange,
  totalLoaded = 0,
  totalAvailable = 0,
}: UsersDataGridProps) {
  const gridRef = useRef<AgGridReactType<GitHubUser>>(null);
  const apiRef = useRef<GridApi<GitHubUser> | null>(null);
  const [filtersExpanded, setFiltersExpanded] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [summaryByCountry, setSummaryByCountry] = useState(false);
  const [selectedCount, setSelectedCount] = useState(0);
  const [visibleColIds, setVisibleColIds] = useState<Set<string>>(DEFAULT_VISIBLE);

  const displayRows = useMemo((): GitHubUser[] => {
    if (!summaryByCountry) return rowData;
    return buildCountrySummaryRows(rowData) as unknown as GitHubUser[];
  }, [rowData, summaryByCountry]);

  const columnDefs = useMemo((): ColDef<GitHubUser>[] => {
    if (!summaryByCountry) return GITHUB_USER_COLUMN_DEFS;
    return GITHUB_USER_COLUMN_DEFS.map((col) => {
      const id = String(col.colId ?? col.field ?? "");
      if (id === "outreachAction") {
        return { ...col, hide: true };
      }
      return col;
    });
  }, [summaryByCountry]);

  const defaultColDef = useMemo(
    () => ({
      ...GITHUB_USER_DEFAULT_COL_DEF,
      floatingFilter: filtersExpanded && !summaryByCountry,
    }),
    [filtersExpanded, summaryByCountry]
  );

  const syncVisibleFromGrid = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    const next = new Set<string>();
    api.getColumns()?.forEach((col) => {
      const id = col.getColId();
      if (col.isVisible()) next.add(id);
    });
    setVisibleColIds(next);
  }, []);

  const applyColumnVisibility = useCallback((colId: string, visible: boolean) => {
    apiRef.current?.setColumnsVisible([colId], visible);
    setVisibleColIds((prev) => {
      const next = new Set(prev);
      if (visible) next.add(colId);
      else next.delete(colId);
      return next;
    });
  }, []);

  const onGridReady = useCallback(
    (e: GridReadyEvent<GitHubUser>) => {
      apiRef.current = e.api;
      try {
        const raw = localStorage.getItem(COLUMN_STATE_KEY);
        if (raw) {
          const state = JSON.parse(raw);
          if (Array.isArray(state)) {
            e.api.applyColumnState({ state, applyOrder: true });
          }
        }
      } catch {
        /* ignore */
      }
      e.api.autoSizeAllColumns();
      syncVisibleFromGrid();
    },
    [syncVisibleFromGrid]
  );

  const onColumnVisible = useCallback(
    (_e: ColumnVisibleEvent) => {
      syncVisibleFromGrid();
    },
    [syncVisibleFromGrid]
  );

  const onSelectionChanged = useCallback((e: SelectionChangedEvent) => {
    setSelectedCount(e.api.getSelectedRows().length);
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    api.setGridOption("rowData", displayRows);
    if (summaryByCountry) {
      api.setColumnsVisible(["outreachAction"], false);
    }
  }, [displayRows, summaryByCountry]);

  const exportCsv = useCallback(() => {
    gridRef.current?.api?.exportDataAsCsv({
      fileName: `github_users_${new Date().toISOString().slice(0, 10)}.csv`,
    });
  }, []);

  const saveColumnState = useCallback(() => {
    const state = apiRef.current?.getColumnState();
    if (state) {
      localStorage.setItem(COLUMN_STATE_KEY, JSON.stringify(state));
    }
  }, []);

  const resetColumns = useCallback(() => {
    apiRef.current?.resetColumnState();
    apiRef.current?.setColumnsVisible(getAllGridColumnIds(), true);
    localStorage.removeItem(COLUMN_STATE_KEY);
    syncVisibleFromGrid();
  }, [syncVisibleFromGrid]);

  const showAllColumns = useCallback(() => {
    apiRef.current?.setColumnsVisible(getAllGridColumnIds(), true);
    syncVisibleFromGrid();
  }, [syncVisibleFromGrid]);

  const hideAllColumns = useCallback(() => {
    const keep = ["login", "email", "country", "outreachAction"];
    getAllGridColumnIds().forEach((id) => {
      apiRef.current?.setColumnsVisible([id], keep.includes(id));
    });
    syncVisibleFromGrid();
  }, [syncVisibleFromGrid]);

  return (
    <AgGridProvider modules={modules}>
      <div className="ag-material-demo">
        <div className="ag-material-demo__toolbar">
          <div className="ag-material-demo__toolbar-left">
            <span className="ag-material-demo__badge">Material</span>
            <input
              type="search"
              className="ag-material-demo__search"
              placeholder="Quick filter…"
              value={quickFilterText}
              onChange={(e) => onQuickFilterChange?.(e.target.value)}
              aria-label="Quick filter"
              disabled={summaryByCountry}
            />
            {summaryByCountry && (
              <span className="ag-material-demo__pill">Summary view</span>
            )}
          </div>
          <div className="ag-material-demo__toolbar-right">
            <span className="ag-material-demo__stat">
              {loading
                ? "Loading…"
                : `${totalLoaded.toLocaleString()} / ${totalAvailable.toLocaleString()} rows`}
              {selectedCount > 0 ? ` · ${selectedCount} selected` : ""}
            </span>
            <button
              type="button"
              className="ag-material-demo__btn"
              onClick={() => setPanelOpen((v) => !v)}
            >
              {panelOpen ? "Hide columns" : "Columns"}
            </button>
            <button
              type="button"
              className="ag-material-demo__btn"
              onClick={() => setFiltersExpanded((v) => !v)}
              disabled={summaryByCountry}
            >
              {filtersExpanded ? "Hide filters" : "Show filters"}
            </button>
            <button type="button" className="ag-material-demo__btn" onClick={resetColumns}>
              Reset layout
            </button>
            <button
              type="button"
              className="ag-material-demo__btn ag-material-demo__btn--primary"
              onClick={exportCsv}
            >
              Export CSV
            </button>
          </div>
        </div>

        <div className="ag-material-demo__group-bar" aria-hidden={summaryByCountry}>
          <span className="ag-material-demo__group-bar-label">Row groups</span>
          <span className="ag-material-demo__group-bar-zone">
            Enable <strong>Summary by country</strong> in the Columns panel for aggregated
            rows (AG Grid pivot mode requires Enterprise).
          </span>
        </div>

        <div
          className={`ag-material-demo__body${panelOpen ? "" : " ag-material-demo__body--no-panel"}`}
        >
          <div
            className="ag-material-demo__grid"
            style={{ height: "calc(72vh - 96px)", minHeight: 400 }}
          >
            <AgGridReact<GitHubUser>
              ref={gridRef}
              theme={githubUsersGridTheme}
              rowData={displayRows}
              columnDefs={columnDefs}
              defaultColDef={defaultColDef}
              components={gridCellRenderers}
              getRowId={(p) => String(p.data?.id ?? p.data?.login)}
              onGridReady={onGridReady}
              onColumnVisible={onColumnVisible}
              onColumnMoved={saveColumnState}
              onColumnResized={saveColumnState}
              onSelectionChanged={onSelectionChanged}
              loading={loading}
              quickFilterText={summaryByCountry ? "" : quickFilterText}
              animateRows
              pagination
              paginationPageSize={100}
              paginationPageSizeSelector={[50, 100, 200, 500, 1000]}
              suppressCellFocus={false}
              enableCellTextSelection
              rowSelection={{
                mode: "multiRow",
                checkboxes: !summaryByCountry,
                headerCheckbox: !summaryByCountry,
              }}
              tooltipShowDelay={400}
              overlayNoRowsTemplate='<span style="color:rgba(0,0,0,0.54);font-family:Roboto,sans-serif">No users match your filters</span>'
              overlayLoadingTemplate='<span style="color:rgba(0,0,0,0.54);font-family:Roboto,sans-serif">Loading…</span>'
            />
          </div>

          {panelOpen && (
            <ColumnsToolPanel
              visibleColIds={visibleColIds}
              onToggleColumn={applyColumnVisibility}
              onShowAll={showAllColumns}
              onHideAll={hideAllColumns}
              summaryByCountry={summaryByCountry}
              onSummaryByCountryChange={setSummaryByCountry}
            />
          )}
        </div>

        <div className="ag-material-demo__statusbar">
          <span>
            Rows: {displayRows.length.toLocaleString()}
            {summaryByCountry ? " (country summaries)" : ""}
          </span>
          <span>Page size via grid footer</span>
        </div>
      </div>
    </AgGridProvider>
  );
}
