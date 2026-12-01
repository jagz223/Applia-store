import { appliaStorage } from "./storage-applia";
import {
  getCachedStoreBySlug,
  getCachedStoreCatalogBundle,
  getCachedStoreProducts,
  setCachedStoreBySlug,
  setCachedStoreCatalogBundle,
  setCachedStoreProducts,
  storeCatalogGeneration,
  type StoreCatalogBundle,
} from "./store-catalog-cache";
import type { Store, StoreProduct } from "@shared/store-schema";

type Inflight<T> = { gen: number; promise: Promise<T> };
const inflightBundles = new Map<number, Inflight<StoreCatalogBundle>>();
const inflightProducts = new Map<number, Inflight<StoreProduct[]>>();
const inflightStoreBySlug = new Map<string, Promise<Store | undefined>>();

export async function getStoreBySlugCached(slug: string): Promise<Store | undefined> {
  const key = slug.trim().toLowerCase();
  if (!key) return undefined;

  const hit = getCachedStoreBySlug(key);
  if (hit !== null) return hit;

  const pending = inflightStoreBySlug.get(key);
  if (pending) return pending;

  const load = (async () => {
    const store = await appliaStorage.getStoreBySlug(key);
    setCachedStoreBySlug(key, store);
    return store;
  })().finally(() => {
    inflightStoreBySlug.delete(key);
  });

  inflightStoreBySlug.set(key, load);
  return load;
}

export async function listStoreProductsCached(storeId: number): Promise<StoreProduct[]> {
  const hit = getCachedStoreProducts(storeId);
  if (hit) return hit;

  const gen = storeCatalogGeneration(storeId);
  const pending = inflightProducts.get(storeId);
  if (pending && pending.gen === gen) return pending.promise;

  const load = (async () => {
    const products = await appliaStorage.listStoreProducts(storeId);
    if (gen === storeCatalogGeneration(storeId)) setCachedStoreProducts(storeId, products);
    return products;
  })().finally(() => {
    if (inflightProducts.get(storeId)?.promise === load) inflightProducts.delete(storeId);
  });

  inflightProducts.set(storeId, { gen, promise: load });
  return load;
}

export async function getStoreCatalogBundleCached(storeId: number): Promise<StoreCatalogBundle> {
  const hit = getCachedStoreCatalogBundle(storeId);
  if (hit) return hit;

  const gen = storeCatalogGeneration(storeId);
  const pending = inflightBundles.get(storeId);
  if (pending && pending.gen === gen) return pending.promise;

  const load = (async () => {
    const [products, categories, subcategories, promotions, banners, popups] = await Promise.all([
      listStoreProductsCached(storeId),
      appliaStorage.listStoreCategories(storeId, { persistRenumber: false }),
      appliaStorage.listStoreSubcategories(storeId),
      appliaStorage.listStorePromotions(storeId),
      appliaStorage.listStoreShowcaseAds(storeId, "banner"),
      appliaStorage.listStoreShowcaseAds(storeId, "popup"),
    ]);
    const bundle: StoreCatalogBundle = {
      products,
      categories,
      subcategories,
      promotions,
      banners,
      popups,
    };
    if (gen === storeCatalogGeneration(storeId)) setCachedStoreCatalogBundle(storeId, bundle);
    return bundle;
  })().finally(() => {
    if (inflightBundles.get(storeId)?.promise === load) inflightBundles.delete(storeId);
  });

  inflightBundles.set(storeId, { gen, promise: load });
  return load;
}
