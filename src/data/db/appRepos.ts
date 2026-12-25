import { openExpoTransitExecutor, openExpoUserExecutor } from './expoSqliteAdapter';
import { FavoritesRepository } from './favoritesRepository';
import { SavedPlacesRepository } from './savedPlacesRepository';
import { TransitRepository } from './transitRepository';

export interface AppRepositories {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
  savedPlacesRepo: SavedPlacesRepository;
}

let cachedPromise: Promise<AppRepositories> | null = null;

/**
 * Singleton leve para compartilhar os repositórios SQLite entre telas Expo Router
 * (ex.: index.tsx e widget-config.tsx) sem reabrir conexões nativas.
 */
export function getAppRepositories(): Promise<AppRepositories> {
  if (!cachedPromise) {
    cachedPromise = (async () => {
      const [transitDb, userDb] = await Promise.all([
        openExpoTransitExecutor(),
        openExpoUserExecutor(),
      ]);
      const favoritesRepo = new FavoritesRepository(userDb);
      await favoritesRepo.initUserSchema();
      return {
        transitRepo: new TransitRepository(transitDb),
        favoritesRepo,
        savedPlacesRepo: new SavedPlacesRepository(userDb),
      };
    })().catch((err) => {
      cachedPromise = null;
      throw err;
    });
  }
  return cachedPromise;
}
