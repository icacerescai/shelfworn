// Public entry point for Shelfworn's 3D manga volume and comic objects.
export { createMockPageSource, drawBackCover, drawComicInsideCover, drawFlap, drawFrontCover, drawInteriorPage, drawPageBlock, drawSpine, SAMPLE_VOLUMES } from './artwork.js'
export { auditSixViews, projectBox } from './audit.js'
export { createComicGeometry, createMangaGeometry, triangleCount } from './geometry.js'
export { createCoverMaterial, createPaperMaterial, createStapleMaterial } from './materials.js'
export { CD_SIZE, COMIC_BASE, halfExtentsOf, kindOf, MANGA_BASE, metricsOf, thicknessOf, wearOf } from './metrics.js'
export { beginClose, beginOpen, createOpenState, evaluateOpenPose, readingTarget, stepOpen } from './motion.js'
export { createRoomMap, createVolumeStage } from './stage.js'
export { createVolumeObject } from './volume.js'
