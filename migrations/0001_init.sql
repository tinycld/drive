-- ferrobase migration, format 1
-- up
CREATE TABLE "drive_access" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "can_write" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_access_can_write" CHECK ("can_write" IN (0, 1)),
    "group_id" TEXT REFERENCES "user_groups"("id") ON DELETE CASCADE,
    "hidden" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_access_hidden" CHECK ("hidden" IN (0, 1)),
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "role" TEXT NOT NULL CONSTRAINT "ck_drive_access_role" CHECK ("role" IN ('owner', 'editor', 'commentor', 'viewer')),
    "share" TEXT REFERENCES "drive_shares"("id") ON DELETE CASCADE,
    "user" TEXT REFERENCES "users"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_drive_access:user,item" ON "drive_access" ("user", "item");
CREATE INDEX "ix_drive_access:user,share" ON "drive_access" ("user", "share");
CREATE UNIQUE INDEX "ix_drive_access:item,share" ON "drive_access" ("item", "share");
CREATE INDEX "ix_drive_access:share" ON "drive_access" ("share");
CREATE INDEX "ix_drive_access:group_id" ON "drive_access" ("group_id");
CREATE INDEX "ix_drive_access:_seq" ON "drive_access" ("_seq");
CREATE TABLE "drive_item_state" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "is_starred" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_item_state_is_starred" CHECK ("is_starred" IN (0, 1)),
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "last_viewed_at" INTEGER CONSTRAINT "ck_drive_item_state_last_viewed_at" CHECK ("last_viewed_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "user" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_drive_item_state:user,item" ON "drive_item_state" ("user", "item");
CREATE INDEX "ix_drive_item_state:item" ON "drive_item_state" ("item");
CREATE INDEX "ix_drive_item_state:user,last_viewed_at" ON "drive_item_state" ("user", "last_viewed_at");
CREATE INDEX "ix_drive_item_state:_seq" ON "drive_item_state" ("_seq");
CREATE TABLE "drive_item_texts" (
    "id" TEXT NOT NULL UNIQUE,
    "body" TEXT CONSTRAINT "ck_drive_item_texts_body" CHECK (octet_length("body") <= 1048576),
    "file" TEXT,
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0,
    "_doc" INTEGER PRIMARY KEY
) STRICT;
CREATE UNIQUE INDEX "ix_drive_item_texts:item" ON "drive_item_texts" ("item");
CREATE INDEX "ix_drive_item_texts:_seq" ON "drive_item_texts" ("_seq");
CREATE VIRTUAL TABLE "_drive_item_texts:fts" USING fts5(
    "body",
    content='drive_item_texts', content_rowid='_doc',
    tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER "_drive_item_texts:fts_ai" AFTER INSERT ON "drive_item_texts" BEGIN
    INSERT INTO "_drive_item_texts:fts"(rowid, "body") VALUES (new."_doc", new."body");
END;
CREATE TRIGGER "_drive_item_texts:fts_ad" AFTER DELETE ON "drive_item_texts" BEGIN
    INSERT INTO "_drive_item_texts:fts"("_drive_item_texts:fts", rowid, "body") VALUES ('delete', old."_doc", old."body");
END;
CREATE TRIGGER "_drive_item_texts:fts_au" AFTER UPDATE OF "body", "_doc" ON "drive_item_texts"
WHEN old."body" IS NOT new."body" OR old."_doc" IS NOT new."_doc" BEGIN
    INSERT INTO "_drive_item_texts:fts"("_drive_item_texts:fts", rowid, "body") VALUES ('delete', old."_doc", old."body");
    INSERT INTO "_drive_item_texts:fts"(rowid, "body") VALUES (new."_doc", new."body");
END;
CREATE TABLE "drive_items" (
    "id" TEXT NOT NULL UNIQUE,
    "attached_to" TEXT REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "auto_versions" TEXT CONSTRAINT "ck_drive_items_auto_versions" CHECK ("auto_versions" IN ('on', 'off')),
    "created_at" INTEGER CONSTRAINT "ck_drive_items_created_at" CHECK ("created_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "created_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "description" TEXT,
    "file" TEXT CONSTRAINT "ck_drive_items_file" CHECK (length("file") = 26),
    "is_folder" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_items_is_folder" CHECK ("is_folder" IN (0, 1)),
    "is_template" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_items_is_template" CHECK ("is_template" IN (0, 1)),
    "mime_type" TEXT,
    "name" TEXT NOT NULL CONSTRAINT "ck_drive_items_name" CHECK (octet_length("name") <= 2000),
    "owner" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "parent" TEXT REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "preview" TEXT CONSTRAINT "ck_drive_items_preview" CHECK (length("preview") = 26),
    "size" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_items_size" CHECK ("size" BETWEEN -9007199254740991 AND 9007199254740991),
    "trashed_at" INTEGER CONSTRAINT "ck_drive_items_trashed_at" CHECK ("trashed_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "trashed_root" TEXT REFERENCES "drive_items"("id") ON DELETE SET NULL,
    "updated" INTEGER CONSTRAINT "ck_drive_items_updated" CHECK ("updated" BETWEEN -8640000000000000 AND 8640000000000000),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0,
    "_doc" INTEGER PRIMARY KEY
) STRICT;
CREATE INDEX "ix_drive_items:owner,size" ON "drive_items" ("owner", "size");
CREATE INDEX "ix_drive_items:parent,name" ON "drive_items" ("parent", "name");
CREATE INDEX "ix_drive_items:owner,parent,name" ON "drive_items" ("owner", "parent", "name");
CREATE INDEX "ix_drive_items:attached_to" ON "drive_items" ("attached_to");
CREATE INDEX "ix_drive_items:trashed_root" ON "drive_items" ("trashed_root");
CREATE INDEX "ix_drive_items:owner,trashed_at" ON "drive_items" ("owner", "trashed_at");
CREATE INDEX "ix_drive_items:updated" ON "drive_items" ("updated");
CREATE INDEX "ix_drive_items:is_template,mime_type,name" ON "drive_items" ("is_template", "mime_type", "name");
CREATE INDEX "ix_drive_items:_seq" ON "drive_items" ("_seq");
CREATE VIRTUAL TABLE "_drive_items:fts" USING fts5(
    "name", "description",
    content='drive_items', content_rowid='_doc',
    tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER "_drive_items:fts_ai" AFTER INSERT ON "drive_items" BEGIN
    INSERT INTO "_drive_items:fts"(rowid, "name", "description") VALUES (new."_doc", new."name", new."description");
END;
CREATE TRIGGER "_drive_items:fts_ad" AFTER DELETE ON "drive_items" BEGIN
    INSERT INTO "_drive_items:fts"("_drive_items:fts", rowid, "name", "description") VALUES ('delete', old."_doc", old."name", old."description");
END;
CREATE TRIGGER "_drive_items:fts_au" AFTER UPDATE OF "name", "description", "_doc" ON "drive_items"
WHEN old."name" IS NOT new."name" OR old."description" IS NOT new."description" OR old."_doc" IS NOT new."_doc" BEGIN
    INSERT INTO "_drive_items:fts"("_drive_items:fts", rowid, "name", "description") VALUES ('delete', old."_doc", old."name", old."description");
    INSERT INTO "_drive_items:fts"(rowid, "name", "description") VALUES (new."_doc", new."name", new."description");
END;
CREATE TABLE "drive_share_links" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "created_by" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "day_downloads" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_share_links_day_downloads" CHECK ("day_downloads" BETWEEN -9007199254740991 AND 9007199254740991),
    "download_day" TEXT,
    "downloads" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_share_links_downloads" CHECK ("downloads" BETWEEN -9007199254740991 AND 9007199254740991),
    "expires_at" INTEGER CONSTRAINT "ck_drive_share_links_expires_at" CHECK ("expires_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "is_active" INTEGER NOT NULL CONSTRAINT "ck_drive_share_links_is_active" CHECK ("is_active" IN (0, 1)),
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "last_used_at" INTEGER CONSTRAINT "ck_drive_share_links_last_used_at" CHECK ("last_used_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "owner" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "role" TEXT NOT NULL CONSTRAINT "ck_drive_share_links_role" CHECK ("role" IN ('editor', 'commentor', 'viewer')),
    "token" TEXT NOT NULL,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_drive_share_links:token" ON "drive_share_links" ("token");
CREATE INDEX "ix_drive_share_links:item" ON "drive_share_links" ("item");
CREATE INDEX "ix_drive_share_links:created_by" ON "drive_share_links" ("created_by");
CREATE INDEX "ix_drive_share_links:owner" ON "drive_share_links" ("owner");
CREATE INDEX "ix_drive_share_links:_seq" ON "drive_share_links" ("_seq");
CREATE TABLE "drive_shares" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "created_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "group_id" TEXT REFERENCES "user_groups"("id") ON DELETE CASCADE,
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "role" TEXT NOT NULL CONSTRAINT "ck_drive_shares_role" CHECK ("role" IN ('editor', 'commentor', 'viewer')),
    "spread_at" INTEGER CONSTRAINT "ck_drive_shares_spread_at" CHECK ("spread_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "user" TEXT REFERENCES "users"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_drive_shares:item,user" ON "drive_shares" ("item", "user");
CREATE UNIQUE INDEX "ix_drive_shares:item,group_id" ON "drive_shares" ("item", "group_id");
CREATE INDEX "ix_drive_shares:user" ON "drive_shares" ("user");
CREATE INDEX "ix_drive_shares:group_id" ON "drive_shares" ("group_id");
CREATE INDEX "ix_drive_shares:_seq" ON "drive_shares" ("_seq");
CREATE TABLE "drive_tree_marks" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "old_parent" TEXT,
    "parent" TEXT,
    "trashed_at" INTEGER CONSTRAINT "ck_drive_tree_marks_trashed_at" CHECK ("trashed_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_drive_tree_marks:item" ON "drive_tree_marks" ("item");
CREATE INDEX "ix_drive_tree_marks:_seq" ON "drive_tree_marks" ("_seq");
CREATE TABLE "drive_versions" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "created_at" INTEGER NOT NULL CONSTRAINT "ck_drive_versions_created_at" CHECK ("created_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "created_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "editors" TEXT CONSTRAINT "ck_drive_versions_editors" CHECK (json_valid("editors")),
    "file" TEXT NOT NULL CONSTRAINT "ck_drive_versions_file" CHECK (length("file") = 26),
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "label" TEXT CONSTRAINT "ck_drive_versions_label" CHECK (octet_length("label") <= 2000),
    "mime_type" TEXT,
    "number" INTEGER NOT NULL CONSTRAINT "ck_drive_versions_number" CHECK ("number" BETWEEN -9007199254740991 AND 9007199254740991),
    "owner" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "size" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_drive_versions_size" CHECK ("size" BETWEEN -9007199254740991 AND 9007199254740991),
    "source" TEXT NOT NULL CONSTRAINT "ck_drive_versions_source" CHECK ("source" IN ('upload', 'user', 'auto')),
    "source_file" TEXT,
    "state" TEXT CONSTRAINT "ck_drive_versions_state" CHECK (length("state") = 26),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_drive_versions:item,number" ON "drive_versions" ("item", "number");
CREATE INDEX "ix_drive_versions:owner,size" ON "drive_versions" ("owner", "size");
CREATE INDEX "ix_drive_versions:_seq" ON "drive_versions" ("_seq");
-- down
-- This step loses the data of: drive_access, drive_item_state, drive_item_texts, drive_items, drive_share_links, drive_shares, drive_tree_marks, drive_versions
-- This step frees the files of: drive/items.file
-- This step frees the files of: drive/items.preview
-- This step frees the files of: drive/versions.file
-- This step frees the files of: drive/versions.state
DROP TABLE "drive_access";
DROP TABLE "drive_item_state";
DROP TRIGGER "_drive_item_texts:fts_ad";
DROP TRIGGER "_drive_item_texts:fts_ai";
DROP TRIGGER "_drive_item_texts:fts_au";
DROP TABLE "_drive_item_texts:fts";
DROP TABLE "drive_item_texts";
DROP TRIGGER "_drive_items:fts_ad";
DROP TRIGGER "_drive_items:fts_ai";
DROP TRIGGER "_drive_items:fts_au";
DROP TABLE "_drive_items:fts";
DROP TABLE "drive_items";
DROP TABLE "drive_share_links";
DROP TABLE "drive_shares";
DROP TABLE "drive_tree_marks";
DROP TABLE "drive_versions";
