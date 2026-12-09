/**
 * Roles are stored as permission keys (tours.view, tours.update …). The roles
 * screen shows them per module as No access / View / Edit, with the keys
 * themselves one click away for anything finer.
 */

export type PermissionModule = { key: string; label: string; group: string; read: string[]; write: string[] };
export type Level = 'none' | 'read' | 'write' | 'custom';

export const LEVEL_LABEL: Record<Level, string> = { none: 'No access', read: 'View', write: 'Edit', custom: 'Custom' };

export const levelOf = (module: PermissionModule, granted: ReadonlySet<string>): Level => {
  const all = [...module.read, ...module.write];
  const held = all.filter((k) => granted.has(k));
  if (!held.length) return 'none';
  if (!module.write.length) return held.length === all.length ? 'read' : 'custom';
  if (held.length === all.length) return 'write';
  if (module.read.length && held.length === module.read.length && module.read.every((k) => granted.has(k))) return 'read';
  return 'custom';
};

/** The levels a module offers: no View step with nothing to view, no Edit step with nothing to change. */
export const levelsFor = (module: PermissionModule): Level[] =>
  !module.read.length ? ['none', 'write'] : !module.write.length ? ['none', 'read'] : ['none', 'read', 'write'];

export const withLevel = (module: PermissionModule, granted: ReadonlySet<string>, level: Exclude<Level, 'custom'>): Set<string> => {
  const next = new Set(granted);
  for (const k of [...module.read, ...module.write]) next.delete(k);
  if (level === 'read' || level === 'write') for (const k of module.read) next.add(k);
  if (level === 'write') for (const k of module.write) next.add(k);
  return next;
};

/** "create, update, publish" from tours.create, tours.update, tours.publish. */
export const actionLabel = (key: string) => (key.split('.')[1] ?? key).replace(/_/g, ' ');

export const groupModules = (modules: PermissionModule[]) => {
  const groups = new Map<string, PermissionModule[]>();
  for (const m of modules) groups.set(m.group, [...(groups.get(m.group) ?? []), m]);
  return [...groups.entries()].map(([label, items]) => ({ label, modules: items }));
};

/** One line per role: "Edit: Bookings, Quotations · View: Tours". */
export const accessSummary = (modules: PermissionModule[], granted: ReadonlySet<string>) => {
  const edit: string[] = [];
  const view: string[] = [];
  for (const m of modules) {
    const level = levelOf(m, granted);
    if (level === 'write' || level === 'custom') edit.push(m.label);
    else if (level === 'read') view.push(m.label);
  }
  return { edit, view };
};
