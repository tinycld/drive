import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { progressText, waitingText } from '../../lib/tree-texts'
import { type TreeJob, useTreeJobStore } from '../../stores/tree-job-store'

/** Below each page of drive: a large move stays in view after the person left its folder. */
export function TreeJobBar() {
    const jobs = useTreeJobStore(s => s.jobs)
    const rows = jobs.map(job => <JobRow key={job.id} job={job} />)
    return <>{rows}</>
}

const textOf = (job: TreeJob) =>
    job.isWaiting ? waitingText(job.total) : progressText(job.verb, job.done, job.total)

function JobRow({ job }: { job: TreeJob }) {
    const color = useThemeColor('primary')
    const stop = useTreeJobStore(s => s.stop)
    return (
        <View
            testID="tree-job"
            className="flex-row items-center gap-2 border-t border-border bg-background px-4 py-2.5"
        >
            <ActivityIndicator size="small" color={color} />
            <Text className="flex-1 text-[13px] text-foreground">{textOf(job)}</Text>
            <Pressable
                accessibilityRole="button"
                disabled={job.isStopping}
                onPress={() => stop(job.id)}
            >
                <Text className="text-[13px] font-medium text-primary">
                    {job.isStopping ? 'Stopping…' : 'Stop'}
                </Text>
            </Pressable>
        </View>
    )
}
