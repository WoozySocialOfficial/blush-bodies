type SessionStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

type SessionManifest = { generation: string; count: number };

// SecureStore entries need to remain small even when a session contains non-ASCII profile data.
const chunkSize = 400;

export const createSecureSessionStorage = (
  secure: SessionStorage,
  legacy: SessionStorage,
  newGeneration: () => string,
): SessionStorage => {
  let pending: Promise<unknown> = Promise.resolve();
  const serialize = <T>(operation: () => Promise<T>) => {
    const result = pending.then(operation);
    pending = result.catch(() => undefined);
    return result;
  };
  const root = (key: string) => `session.${key}`;
  const part = (key: string, generation: string, index: number) => `${root(key)}.${generation}.${index}`;
  const readManifest = async (key: string): Promise<SessionManifest | null> => {
    const raw = await secure.getItem(root(key));
    if (raw === null) return null;
    const manifest = JSON.parse(raw) as Partial<SessionManifest> | null;
    if (!manifest || typeof manifest.count !== "number" || !Number.isSafeInteger(manifest.count) || manifest.count < 0 ||
        typeof manifest.generation !== "string" || !/^[a-z0-9-]+$/i.test(manifest.generation))
      throw new Error("The stored session could not be read.");
    return { count: manifest.count, generation: manifest.generation };
  };
  const discardParts = async (key: string, manifest: SessionManifest) => {
    for (let i = 0; i < manifest.count; i++)
      await secure.removeItem(part(key, manifest.generation, i)).catch(() => undefined);
  };
  const write = async (key: string, value: string) => {
    const previous = await readManifest(key);
    const characters = Array.from(value);
    const generation = newGeneration();
    const next = { generation, count: Math.ceil(characters.length / chunkSize) };
    try {
      for (let i = 0; i < next.count; i++) {
        const offset = i * chunkSize;
        await secure.setItem(part(key, generation, i), characters.slice(offset, offset + chunkSize).join(""));
      }
      // The previous version stays readable until every replacement entry has been written.
      await secure.setItem(root(key), JSON.stringify(next));
    } catch (error) {
      await discardParts(key, next);
      throw error;
    }
    if (previous) await discardParts(key, previous);
    await legacy.removeItem(key);
  };

  return {
    getItem: (key) => serialize(async () => {
      const manifest = await readManifest(key);
      if (!manifest) {
        const value = await legacy.getItem(key);
        if (value !== null) await write(key, value);
        return value;
      }
      const parts: string[] = [];
      for (let i = 0; i < manifest.count; i++) {
        const entry = await secure.getItem(part(key, manifest.generation, i));
        if (entry === null) throw new Error("The stored session was incomplete.");
        parts.push(entry);
      }
      // Finish the migration if the app was closed after writing SecureStore.
      if (await legacy.getItem(key) !== null) await legacy.removeItem(key);
      return parts.join("");
    }),
    setItem: (key, value) => serialize(() => write(key, value)),
    removeItem: (key) => serialize(async () => {
      await legacy.removeItem(key);
      const manifest = await readManifest(key);
      if (!manifest) return;
      await secure.removeItem(root(key));
      await discardParts(key, manifest);
    }),
  };
};
