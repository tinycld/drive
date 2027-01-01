/** The question of a delete for good. `count` is null for a file, and until the items of a folder are counted. */
export function deleteText(
    item: { name: string; isFolder: boolean },
    count: number | null,
    atMost: number
) {
    const end = 'deleted permanently. You cannot undo this.'
    if (!item.isFolder) return `“${item.name}” will be ${end}`
    // The count has only what went to the trash with the folder
    const alone = 'Files from this folder that are in the trash on their own are deleted too.'
    return `“${item.name}”${within(count, atMost)} will be ${end} ${alone}`
}

export const deleteManyText = (count: number) =>
    `${count} items will be deleted permanently, and all in their folders. You cannot undo this.`

function within(count: number | null, atMost: number) {
    if (count === null) return ' and all in it'
    if (count === 0) return ''
    if (count > atMost) return ' and more than 1,000 items in it'
    return ` and the ${count === 1 ? '1 item' : `${count} items`} in it`
}
