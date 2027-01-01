-- ferrobase migration, format 1
-- up
CREATE TABLE "drivestub_comments" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "body" TEXT NOT NULL,
    "item" TEXT NOT NULL REFERENCES "drive_items"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_drivestub_comments:item" ON "drivestub_comments" ("item");
CREATE INDEX "ix_drivestub_comments:_seq" ON "drivestub_comments" ("_seq");
-- down
-- This step loses the data of: drivestub_comments
DROP TABLE "drivestub_comments";
