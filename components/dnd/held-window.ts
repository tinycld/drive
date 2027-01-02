// The rows that a list keeps during the drag of a device. The events of a touch go to the view that got it, and a row
// that the list gives to another item gets no more of them. An edge scroll can take the row of the drag far from the
// screen, so the list keeps each row that it passes until the drag ends

// The default of FlashList on a device. A list that gets no number keeps the one that it had
const DRAW_DISTANCE = 250
// More than the height of each list
const WHOLE_LIST = 1_000_000_000

export function drawDistanceFor(isHeld: boolean) {
    return isHeld ? WHOLE_LIST : DRAW_DISTANCE
}
