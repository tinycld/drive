/** The question of a delete for good. `count` is null for a file, and until the items of a folder are counted. */
export function deleteText(
    item: { name: string; isFolder: boolean },
    count: number | null,
    atMost: number
) {
    const end = 'deleted permanently. You cannot undo this.'
    if (!item.isFolder) return `“${item.name}” will be ${end}`
    if (count === null) return `“${item.name}” and all in it will be ${end}`
    if (count === 0) return `“${item.name}” will be ${end}`
    if (count > atMost) return `“${item.name}” and more than 1,000 items in it will be ${end}`
    const items = count === 1 ? '1 item' : `${count} items`
    return `“${item.name}” and the ${items} in it will be ${end}`
}
