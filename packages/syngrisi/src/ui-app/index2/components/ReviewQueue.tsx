import * as React from 'react';
import { Anchor, Badge, Button, Container, Group, Pagination, Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import config from '@config';
import { useDocumentTitle } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ChecksService, GenericService } from '@shared/services';
import { errorMsg, successMsg } from '@shared/utils/utils';
import { useParams } from '@hooks/useParams';
import { useSimilar } from '@hooks/useSimilar';
import { CheckModal } from './Tests/Table/Checks/CheckModal';

interface Item {
    _id: string;
    name: string;
    branch: string;
    app: { _id: string; name: string };
    run?: { _id: string; name: string };
    test?: { name: string };
    status: string[];
    markedAs?: string;
    diffId?: { filename: string };
    actualSnapshotId?: { _id: string; filename: string };
    viewport: string;
    browserName: string;
}

export default function ReviewQueue() {
    useDocumentTitle('Review Queue');
    const [params] = useSearchParams();
    const { query, setQuery } = useParams();
    const similar = useSimilar();
    const client = useQueryClient();
    const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
    const status = params.get('status');
    const scope = ['app', 'branch', 'run'].filter(key => params.get(key));
    // Failed comparisons can inherit the approval of the reference image.
    // Approving the actual screenshot changes a failed check to passed.
    const failed = { status: 'failed', markedAs: { $ne: 'bug' } };
    const unreviewed = { status: 'new', markedAs: { $nin: ['accepted', 'bug'] } };
    const filter = {
        ...Object.fromEntries(scope.map(key => [key, params.get(key)])),
        ...(status === 'failed' ? failed : status === 'new' ? unreviewed : { $or: [failed, unreviewed] }),
        ...(similar.similarTo ? { _id: { $in: similar.ids } } : {}),
    };
    const queue = useQuery({
        queryKey: ['review_queue', filter, page],
        queryFn: () => GenericService.get<Item>('checks', filter, {
            limit: '50', page: String(page), populate: 'app,run,test,diffId,actualSnapshotId', sortBy: '_id:desc',
        }, 'review_queue'),
        enabled: !similar.similarTo || (!similar.isLoading && similar.ids.length > 0),
        refetchOnWindowFocus: false,
    });
    const rawItems = queue.data?.results || [];
    const items = similar.similarTo
        ? [...rawItems].sort((a, b) => similar.ids.indexOf(a._id) - similar.ids.indexOf(b._id))
        : rawItems;
    const acceptableClusterItems = similar.similarTo
        ? items.filter(item => item.status?.[0] === 'failed' && item.markedAs !== 'bug' && item.actualSnapshotId?._id)
        : [];
    const open = (id?: string) => setQuery({ checkId: id, modalIsOpen: id ? 'true' : undefined });
    const changeFilter = (key: string, value?: string) => setQuery({ [key]: value, page: undefined });
    const decision = useMutation({
        mutationFn: ({ id, action, snapshot }: { id: string; action: 'accepted' | 'bug'; snapshot: string }) =>
            action === 'accepted'
                ? ChecksService.acceptCheck({ check: { _id: id }, newBaselineId: snapshot })
                : ChecksService.markBug(id),
        onError: () => errorMsg({ error: 'Could not save the decision. Check the result before retrying.' }),
        onSuccess: async (_, { id, action }) => {
            successMsg({ message: action === 'accepted' ? 'Baseline accepted' : 'Marked as bug' });
            client.removeQueries({ queryKey: ['check_for_modal', id], exact: true });
            await client.invalidateQueries({ queryKey: ['review_queue'], refetchType: 'none' });
            const index = items.findIndex(item => item._id === id);
            const fresh = await queue.refetch();
            const remaining = fresh.isSuccess ? fresh.data.results : [];
            // Re-read after each decision so checks already handled by teammates are skipped.
            const next = remaining[index] || remaining[0];
            open(next?._id);
            if (fresh.isSuccess && !next && page > 1) setQuery({ page: String(page - 1) });
        },
    });
    const acceptCluster = useMutation({
        mutationFn: async (list: Item[]) => {
            for (const item of list) {
                await ChecksService.acceptCheck({ check: { _id: item._id }, newBaselineId: item.actualSnapshotId!._id });
            }
            return list;
        },
        onError: async () => {
            errorMsg({ error: 'Could not accept the cluster. Check the result before retrying.' });
            await queue.refetch();
        },
        onSuccess: async (list) => {
            for (const item of list) {
                client.removeQueries({ queryKey: ['check_for_modal', item._id], exact: true });
            }
            await client.invalidateQueries({ queryKey: ['review_queue'], refetchType: 'none' });
            await queue.refetch();
            successMsg({ message: `Accepted ${list.length} checks in cluster` });
        },
    });
    const active = query.modalIsOpen === 'true' && items.some(item => item._id === query.checkId);
    return (
        <Container size="lg" py="xl">
            <Stack gap="lg">
                <Anchor href="/" size="sm">← Test results</Anchor>
                <Group justify="space-between">
                    <div>
                        <Title order={1}>Review Queue</Title>
                        <Text c="dimmed">Review new screenshots and failed comparisons across tests.</Text>
                    </div>
                    <Group>
                        {acceptableClusterItems.length > 0 && (
                            <Button
                                color="teal"
                                data-test="accept-cluster-button"
                                loading={acceptCluster.isPending}
                                onClick={() => acceptCluster.mutate(acceptableClusterItems)}
                            >
                                Accept cluster ({acceptableClusterItems.length})
                            </Button>
                        )}
                        <Button disabled={!items.length} onClick={() => open(items[0]._id)}>Start review</Button>
                    </Group>
                </Group>
                <Group justify="space-between">
                    <Group>
                        <SegmentedControl value={status || 'all'}
                            onChange={value => changeFilter('status', value === 'all' ? undefined : value)}
                            data={[{ label: 'All open', value: 'all' }, { label: 'Failed', value: 'failed' }, { label: 'New', value: 'new' }]} />
                        <Text fw={600} aria-live="polite">{queue.data?.totalResults ?? (similar.similarTo && !similar.isLoading && !similar.ids.length ? 0 : '…')} to review</Text>
                    </Group>
                    <Button variant="default" loading={queue.isFetching} onClick={() => queue.refetch()}>Refresh</Button>
                </Group>
                {(!!scope.length || !!similar.similarTo) && <Group>
                    {scope.map(key => (
                        <Button key={key} variant="light" size="xs" onClick={() => changeFilter(key)}>
                            {key} · {key === 'branch' ? params.get(key) : items[0]?.[key as 'app' | 'run']?.name || params.get(key)} ×
                        </Button>
                    ))}
                    {similar.similarTo && (
                        <Button
                            variant="light"
                            color="grape"
                            size="xs"
                            data-test="review-queue-similar-chip"
                            onClick={() => changeFilter('similarTo', undefined)}
                        >
                            AI Match cluster ({items.length}) ×
                        </Button>
                    )}
                </Group>}
                {queue.isError && <Text c="red" role="alert">Unable to load the queue. Try refreshing.</Text>}
                {(queue.isLoading || similar.isLoading) && <Text>Loading comparisons…</Text>}
                {((queue.isSuccess && !items.length) || (similar.similarTo && !similar.isLoading && !similar.ids.length)) && <Text>No open comparisons in this selection.</Text>}
                {queue.isSuccess && query.checkId && !active && !decision.isPending &&
                    <Text>This check is no longer in this queue.</Text>}
                <Stack gap="xs">
                    {items.map(item => {
                        const preview = item.diffId?.filename || item.actualSnapshotId?.filename;
                        return (
                            <Paper key={item._id} withBorder p="md" radius="md">
                                <Group justify="space-between">
                                    {preview && <img alt="" loading="lazy" width={122} height={76}
                                        style={{ objectFit: 'contain', borderRadius: 5, background: 'var(--mantine-color-default-hover)' }}
                                        src={`${config.baseUri}/snapshoots/${preview}`} />}
                                    <Stack gap={4} style={{ flex: 1, minWidth: 190, overflowWrap: 'anywhere' }}>
                                        <Group gap="sm">
                                            <Badge color={item.status[0] === 'failed' ? 'red' : 'blue'} variant="light">{item.status[0]}</Badge>
                                            {similar.similarTo && (
                                                <Badge color="grape" variant="light" data-test="review-similarity-score">
                                                    ~{Math.round((similar.scoreById.get(item._id) ?? 1) * 100)}%
                                                </Badge>
                                            )}
                                            <Text fw={600}>{item.name}</Text>
                                        </Group>
                                        <Text size="sm" c="dimmed">{[item.test?.name !== item.name && item.test?.name, item.browserName, item.viewport].filter(Boolean).join(' · ')}</Text>
                                        <Group gap="md">
                                            {item.app && <Anchor component="button" size="sm" onClick={() => changeFilter('app', item.app._id)}>{item.app.name}</Anchor>}
                                            <Anchor component="button" size="sm" onClick={() => changeFilter('branch', item.branch)}>{item.branch}</Anchor>
                                            {item.run && <Anchor component="button" size="sm" onClick={() => changeFilter('run', item.run?._id)}>{item.run.name}</Anchor>}
                                        </Group>
                                    </Stack>
                                    <Button variant="light" onClick={() => open(item._id)}>Review</Button>
                                </Group>
                            </Paper>
                        );
                    })}
                </Stack>
                {(page > 1 || (queue.data?.totalPages || 0) > 1) &&
                    <Pagination total={Math.max(page, queue.data?.totalPages || 1)} value={page} onChange={value => setQuery({ page: String(value) })} />}
            </Stack>
            {active && <CheckModal relatedRendered={false} review={{
                items, pending: decision.isPending,
                decide: (id, action, snapshot) => decision.mutate({ id, action, snapshot }),
            }} />}
        </Container>
    );
}
