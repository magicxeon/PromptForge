import { createPage, assertOwnerScope } from '../repositoryContracts.js';
import { normalizeGenerationHistoryRecord } from '../recordNormalizer.js';
import { historyRepository } from './HistoryRepository.js';
import { mockUserRepo } from '../identity/MockUserRepository.js';
import { generationGroupRepository } from './GenerationGroupRepository.js';

export class GenerationResultRepository {
  constructor({
    historyStore = historyRepository,
    userRepository = mockUserRepo,
    groupRepository = generationGroupRepository
  } = {}) {
    this.historyStore = historyStore;
    this.userRepository = userRepository;
    this.groupRepository = groupRepository;
  }

  async findStoryboardSourceForOwner(id, actor) {
    if (!id || !actor?.userId || !actor?.username) return null;
    const history = await this.historyStore.getById(id);
    if (history) {
      const ownerId = history.ownerUserId || history.owner_user_id;
      const owned = ownerId ? ownerId === actor.userId : history.username === actor.username;
      return owned ? history : null;
    }
    // Recovery is limited to server-recorded, completed Cinematic outputs.
    const stored = await this.groupRepository.findCompletedStoryboardChildForOwner(id, actor.userId);
    if (!stored || stored.group.actorUsername !== actor.username) return null;
    const { result } = stored.child;
    return {
      id,
      username: stored.group.actorUsername,
      imageUrl: result.imageUrl,
      mimeType: result.mimeType || null,
      width: result.width || null,
      height: result.height || null,
      generationMode: stored.group.generationMode,
      storyboardRenderStyle: result.storyboardRenderStyle || null,
      providerOutputProvenance: result.providerOutputProvenance || null
    };
  }

  async findById(id) {
    const historyItem = await this.historyStore.getById(id);
    return historyItem ? normalizeGenerationHistoryRecord(historyItem, this.userRepository) : null;
  }

  async findByIdForOwner(id, ownerUserId) {
    const item = await this.findById(id);
    return item?.ownerUserId === ownerUserId ? item : null;
  }

  async findByIds(ids = []) {
    const requestedIds = new Set((Array.isArray(ids) ? ids : []).filter(Boolean));
    if (!requestedIds.size) return [];
    const historyItems = await this.historyStore.readAll();
    return Promise.all(
      historyItems
        .filter(item => requestedIds.has(item.id))
        .map(item => normalizeGenerationHistoryRecord(item, this.userRepository))
    );
  }

  async findByCharacterProfileIds(profileIds = []) {
    const requestedIds = new Set((Array.isArray(profileIds) ? profileIds : []).filter(Boolean));
    if (!requestedIds.size) return [];
    const historyItems = await this.historyStore.readAll();
    const items = await Promise.all(
      historyItems
        .filter(item => requestedIds.has(item?.characterProfileContext?.characterProfileId))
        .map(item => normalizeGenerationHistoryRecord(item, this.userRepository))
    );
    return items.sort((left, right) => generationTimestamp(right) - generationTimestamp(left));
  }

  async findByOwner(ownerUserId, query = {}) {
    const owner = await this.userRepository.findById(ownerUserId);
    if (!ownerUserId) return createPage([]);
    const page = await this.historyStore.listPage({
      cursor: query.cursor || null,
      limit: query.limit,
      collectionId: query.collectionId || 'all',
      allowedJobIds: query.allowedJobIds || null,
      filterKey: JSON.stringify({ ownerUserId, filter: query.filterKey || null }),
      itemFilter: item => {
        const explicitOwner = item.ownerUserId || item.owner_user_id;
        const owned = explicitOwner ? explicitOwner === ownerUserId
          : Boolean(owner && item.username === owner.username);
        return owned && (!query.itemFilter || query.itemFilter(item));
      },
      username: null
    });
    const items = await Promise.all(page.items.map(item => normalizeGenerationHistoryRecord(item, this.userRepository)));
    return createPage(items, { nextCursor: page.nextCursor, hasMore: page.hasMore });
  }

  async findOutputByUrlForOwner(outputUrl, ownerUserId) {
    if (!outputUrl || !ownerUserId) return null;
    const item = (await this.historyStore.readAll()).find(record =>
      (record.ownerUserId || record.owner_user_id) === ownerUserId
      && [record.imageUrl, record.thumbnailUrl, record.videoUrl, record.posterUrl].includes(outputUrl)
    );
    return item ? normalizeGenerationHistoryRecord(item, this.userRepository) : null;
  }

  async assertOwner(id, ownerUserId) {
    const result = await this.findById(id);
    return assertOwnerScope(result, ownerUserId);
  }
}

function generationTimestamp(item = {}) {
  const value = Number(item.timestamp);
  if (Number.isFinite(value)) return value;
  const parsed = Date.parse(item.createdAt || item.updatedAt || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export const generationResultRepo = new GenerationResultRepository();
