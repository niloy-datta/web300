/**
 * Fastify CMS Backend for SHL Static Website
 *
 * Replaces legacy ops/vps-cms/server.py.
 * Nginx authenticates /admin/ with HTTP Basic Auth before proxying requests to this service.
 * This process MUST listen on loopback (127.0.0.1), never on a public interface.
 */
import { DatabaseSync } from 'node:sqlite';
import { FastifyInstance } from 'fastify';
export declare const HERE: string;
export declare const DATA: string;
export declare const DATABASE: string;
export declare const SEED: string;
export declare const MEDIA: string;
export declare const BUILD: string;
export declare const SITE_ORIGIN: string;
export declare const PORT: number;
export declare const HOST: string;
export declare const MAX_JSON: number;
export declare const MAX_IMAGE: number;
export interface VersionRow {
    id: number;
    revision: string;
    content: string;
    created_at: string;
}
export declare function connect(databasePath?: string): DatabaseSync;
export declare function digest(value: string): string;
export declare function timestamp(): string;
export declare function initialize(db: DatabaseSync, seedPath?: string, mediaPath?: string): void;
export declare function getCurrentVersion(db: DatabaseSync): VersionRow;
export declare function exportContent(db: DatabaseSync, targetPath: string): void;
export declare function validContent(content: unknown): content is Record<string, unknown>;
export declare function getImageExtension(buf: Buffer): string | null;
export interface BuildAppOptions {
    db?: DatabaseSync;
    dataDir?: string;
    mediaDir?: string;
    buildCommand?: string;
    siteOrigin?: string;
    logger?: boolean;
}
export declare function buildApp(opts?: BuildAppOptions): FastifyInstance;
