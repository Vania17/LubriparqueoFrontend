export type AppSection =
  | 'dashboard'
  | 'inquilinos'
  | 'pagos'
  | 'parqueo'
  | 'reportes'
  | 'contabilidad';

export type NavigationItem = {
  id: AppSection;
  label: string;
  description: string;
};
