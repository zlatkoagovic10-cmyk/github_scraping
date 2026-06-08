import { themeMaterial } from "ag-grid-community";

/**
 * Matches ag-grid.com/example/?theme=material
 * Material Design: indigo primary (#3f51b5), pink accent (#ff4081), Roboto, light header.
 */
export const githubUsersGridTheme = themeMaterial.withParams({
  primaryColor: "#3f51b5",
  accentColor: "#ff4081",
  backgroundColor: "#ffffff",
  foregroundColor: "rgba(0, 0, 0, 0.87)",
  headerBackgroundColor: "#fafafa",
  headerTextColor: "rgba(0, 0, 0, 0.54)",
  borderColor: "#e0e0e0",
  oddRowBackgroundColor: "#ffffff",
  rowHoverColor: "rgba(0, 0, 0, 0.04)",
  selectedRowBackgroundColor: "rgba(63, 81, 181, 0.12)",
  rangeSelectionBorderColor: "#3f51b5",
  checkboxCheckedBackgroundColor: "#ff4081",
  fontFamily: [
    { googleFont: "Roboto" },
    "Helvetica",
    "Arial",
    "sans-serif",
  ],
  fontSize: 13,
  headerFontSize: 13,
  spacing: 4,
  borderRadius: 2,
  wrapperBorderRadius: 2,
  wrapperBorder: true,
  cellHorizontalPadding: 16,
  headerHeight: 48,
  rowHeight: 42,
  listItemHeight: 40,
});

export const AG_GRID_MATERIAL = {
  primary: "#3f51b5",
  accent: "#ff4081",
  headerBg: "#fafafa",
  border: "#e0e0e0",
  pageBg: "#f5f5f5",
} as const;
