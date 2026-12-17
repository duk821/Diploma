// Файлын хадгалалт: production-д Supabase Storage (private bucket), тест/локалд санах ой.
// Файл API-аар дамжихгүй (Vercel function-ий body хязгаар): browser signed URL руу шууд илгээнэ.
import { createClient } from '@supabase/supabase-js'
import { notFound } from '../common/errors.js'

export interface StoredObject {
  size: number
  contentType: string
}

export interface FileStorage {
  createUploadUrl(key: string): Promise<{ url: string; token: string }>
  /** inline: хөтөч дотор нээх (PDF харах), үгүй бол файл татна. */
  createDownloadUrl(key: string, fileName: string, expiresInSec: number, inline?: boolean): Promise<string>
  /** Объект байхгүй бол null. */
  stat(key: string): Promise<StoredObject | null>
  remove(key: string): Promise<void>
  /** AI шалгалтад: файлын агуулга. Байхгүй бол null. */
  read(key: string): Promise<Buffer | null>
}

export function createSupabaseStorage(url: string, serviceKey: string, bucket: string): FileStorage {
  const storage = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }).storage
  const b = storage.from(bucket)
  return {
    async createUploadUrl(key) {
      let { data, error } = await b.createSignedUploadUrl(key)
      // Bucket байхгүй (шинэ/сэргээсэн Supabase төсөл): private bucket үүсгээд дахин оролдоно
      if (error && /related resource does not exist|bucket not found/i.test(error.message)) {
        const created = await storage.createBucket(bucket, { public: false })
        if (created.error && !/already exists/i.test(created.error.message)) throw created.error
        ;({ data, error } = await b.createSignedUploadUrl(key))
      }
      if (error || !data) throw error
      return { url: data.signedUrl, token: data.token }
    },
    async createDownloadUrl(key, fileName, expiresInSec, inline = false) {
      const { data, error } = await b.createSignedUrl(key, expiresInSec, inline ? undefined : { download: fileName })
      // Хадгалалтаас устсан файл: серверийн алдаа биш, 404
      if (error && /not found|does not exist/i.test(error.message)) throw notFound('Файл хадгалалтаас олдсонгүй. Дахин илгээнэ үү.')
      if (error) throw error
      return data.signedUrl
    },
    async stat(key) {
      if (!(await b.exists(key)).data) return null
      const { data, error } = await b.info(key)
      if (error) throw error
      return { size: Number(data.size ?? 0), contentType: String(data.contentType ?? '') }
    },
    async remove(key) {
      const { error } = await b.remove([key])
      if (error) throw error
    },
    async read(key) {
      const { data, error } = await b.download(key)
      if (error) return null
      return Buffer.from(await data.arrayBuffer())
    },
  }
}

/** Тест/локал: «upload»-ыг put()-оор дуурайна. */
export function createMemoryStorage() {
  const objects = new Map<string, StoredObject>()
  const bytes = new Map<string, Buffer>()
  const storage: FileStorage & { put(key: string, o: StoredObject, data?: Buffer): void; objects: Map<string, StoredObject> } = {
    objects,
    put: (key, o, data) => {
      objects.set(key, o)
      if (data) bytes.set(key, data)
    },
    async read(key) {
      return bytes.get(key) ?? null
    },
    async createUploadUrl(key) {
      return { url: `memory://upload/${key}`, token: 'memory-token' }
    },
    async createDownloadUrl(key, fileName, _ttl, inline = false) {
      return `memory://download/${key}?name=${encodeURIComponent(fileName)}${inline ? '&inline=1' : ''}`
    },
    async stat(key) {
      return objects.get(key) ?? null
    },
    async remove(key) {
      objects.delete(key)
      bytes.delete(key)
    },
  }
  return storage
}
