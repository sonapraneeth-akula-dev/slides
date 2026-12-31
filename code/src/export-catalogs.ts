import type { ExportDocumentData } from './export-player';
import { applyCatalogs } from './runtime-data';

// Must be the first import of export-player: catalog-backed modules read their data while evaluating.
const payload = document.getElementById('slides-export-payload')?.textContent;
if (payload) {
  const { catalogs } = JSON.parse(payload) as ExportDocumentData;
  if (catalogs) applyCatalogs(catalogs);
}
