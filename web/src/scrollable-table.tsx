import type { ReactNode } from "react";

type ScrollableTableProps = {
  label: string;
  className: string;
  columns: readonly string[];
  children: ReactNode;
};

export default function ScrollableTable({
  label,
  className,
  columns,
  children,
}: ScrollableTableProps) {
  return (
    <div
      className="table-scroll"
      role="region"
      aria-label={label}
      // Keyboard users need focus on this region to scroll the full table.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table className={className}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
