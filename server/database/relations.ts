import * as schema from './schema';
import { defineRelations } from 'drizzle-orm';

export const relations = defineRelations(schema, r => ({
  cameraTable: {
    site: r.one.siteTable({ from: r.cameraTable.siteId, to: r.siteTable.id, optional: false }),
  },
  visitTable: {
    site: r.one.siteTable({ from: r.visitTable.siteId, to: r.siteTable.id, optional: false }),
    detections: r.many.detectionTable(),
    species: r.many.visitSpeciesTable(),
    favorites: r.many.favoriteTable(),
  },
  favoriteTable: {
    visit: r.one.visitTable({ from: r.favoriteTable.visitId, to: r.visitTable.id, optional: false }),
  },
  visitSpeciesTable: {
    visit: r.one.visitTable({ from: r.visitSpeciesTable.visitId, to: r.visitTable.id, optional: false }),
    species: r.one.speciesTable({ from: r.visitSpeciesTable.speciesId, to: r.speciesTable.id, optional: false }),
  },
  detectionTable: {
    visit: r.one.visitTable({ from: r.detectionTable.visitId, to: r.visitTable.id }),
    species: r.one.speciesTable({ from: r.detectionTable.speciesId, to: r.speciesTable.id }),
    reviewer: r.one.userTable({ from: r.detectionTable.reviewedBy, to: r.userTable.id }),
    camera: r.one.cameraTable({ from: r.detectionTable.cameraId, to: r.cameraTable.id, optional: false }),
  },
  shareTable: {
    visit: r.one.visitTable({ from: r.shareTable.visitId, to: r.visitTable.id }),
    site: r.one.siteTable({ from: r.shareTable.siteId, to: r.siteTable.id }),
  },
}));
