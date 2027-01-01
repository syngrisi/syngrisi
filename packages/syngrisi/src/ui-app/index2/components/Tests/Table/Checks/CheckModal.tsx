/* eslint-disable prefer-arrow-callback,no-nested-ternary,no-underscore-dangle,react/jsx-one-expression-per-line,max-len */
import * as React from 'react';
import {
    ActionIcon,
    Group,
    Loader,
    LoadingOverlay,
    Modal,
    Stack,
    Text,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useEffect, useState, useRef, Suspense, lazy } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { IconX } from '@tabler/icons-react';
import { useParams } from '@hooks/useParams';
import { GenericService } from '@shared/services';


const CheckDetails = lazy(() => import('@index/components/Tests/Table/Checks/CheckDetails/CheckDetails').then(m => ({ default: m.CheckDetails })));

export interface ReviewSession {
    items: { _id: string }[];
    pending: boolean;
    decide: (id: string, action: 'accepted' | 'bug', snapshot: string) => void;
}

interface Props {
    review?: ReviewSession;
    relatedRendered?: boolean;
    apikey?: string;
    testList?: any[];
}

export function CheckModal({ review, relatedRendered = true, apikey, testList = [] }: Props) {
    const { query, setQuery } = useParams();
    const [checkModalOpened, checkModalHandlers] = useDisclosure(false);
    const pollCountRef = useRef(0);
    const queryClient = useQueryClient();

    const [initCheckId, setInitCheckId] = useState<string>('');
    useEffect(function onCheckIdChange() {
        if (query.checkId && query.modalIsOpen === 'true') {
            setInitCheckId(query.checkId);
            checkModalHandlers.open();
        } else if (checkModalOpened) {
            // params no longer point at an open check (e.g. "Find similar" navigated away) → close
            checkModalHandlers.close();
            setInitCheckId('');
        }
    }, [query.modalIsOpen, query.checkId]);

    const closeHandler = React.useCallback(() => {
        if (review?.pending) return;
        checkModalHandlers.close();
        setQuery({ checkId: undefined });
        setQuery({ modalIsOpen: undefined });
        setInitCheckId('');
    }, [checkModalHandlers, review?.pending, setQuery]);

    useEffect(function onModalEscapeKey() {
        if (!checkModalOpened) return undefined;
        let overlayOpenOnKeyDownCapture = false;
        const onCapture = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            overlayOpenOnKeyDownCapture = Array.from(
                document.querySelectorAll('[data-check="capture-hints-details"], [role="menu"], .mantine-Popover-dropdown'),
            ).some((el) => el.getClientRects().length > 0);
        };
        const onBubble = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            const shouldSkipModalClose = event.defaultPrevented || overlayOpenOnKeyDownCapture;
            overlayOpenOnKeyDownCapture = false;
            if (shouldSkipModalClose) return;
            closeHandler();
        };
        window.addEventListener('keydown', onCapture, true);
        window.addEventListener('keydown', onBubble, false);
        return () => {
            window.removeEventListener('keydown', onCapture, true);
            window.removeEventListener('keydown', onBubble, false);
        };
    }, [checkModalOpened, closeHandler]);

    const cachedPreviewCheck = React.useMemo(() => {
        if (!initCheckId) return undefined;

        const cachedModalData = queryClient.getQueryData(['check_for_modal', initCheckId]) as any;
        const cachedModalCheck = cachedModalData?.results?.[0];
        if (cachedModalCheck) return cachedModalCheck;

        const previewQueries = queryClient.getQueriesData({ queryKey: ['preview_checks'] });
        for (const [, data] of previewQueries) {
            const check = (data as any)?.results?.find?.((item: any) => item?._id === initCheckId);
            if (check) return check;
        }

        return undefined;
    }, [initCheckId, queryClient]);

    const cachedSiblingChecks = React.useMemo(() => {
        const testId = cachedPreviewCheck?.test?._id || cachedPreviewCheck?.test;
        if (!testId) return [];

        const previewQueries = queryClient.getQueriesData({ queryKey: ['preview_checks'] });
        for (const [queryKey, data] of previewQueries) {
            if ((queryKey as any[])?.[1] !== testId) continue;
            return (data as any)?.results || [];
        }

        return [];
    }, [cachedPreviewCheck?._id, queryClient]);

    const hasPopulatedEntity = (entity: any) => Boolean(entity && typeof entity === 'object' && (entity._id || entity.id));
    const hasNamedEntity = (entity: any) => Boolean(hasPopulatedEntity(entity) && entity.name);
    const hasSnapshotData = (snapshot: any) => Boolean(hasPopulatedEntity(snapshot) && snapshot.filename);

    const needsCheckRefetch = (check: any) => {
        if (!check) return true;
        if (!hasNamedEntity(check.test) || !hasNamedEntity(check.suite) || !hasNamedEntity(check.app)) return true;
        if (!hasSnapshotData(check.baselineId) || !hasSnapshotData(check.actualSnapshotId)) return true;
        if (check.diffId && !hasSnapshotData(check.diffId)) return true;
        if (!check.diffId && check.status?.[0] !== 'new' && check.status?.[0] !== 'passed') return true;
        return false;
    };

    const hasHydratedCachedCheck = Boolean(cachedPreviewCheck) && !needsCheckRefetch(cachedPreviewCheck);
    const shouldFetchCheck = checkModalOpened && needsCheckRefetch(cachedPreviewCheck);

    const checkQuery = useQuery(
        {
            queryKey: [
                'check_for_modal',
                initCheckId,
            ],
            queryFn: () => GenericService.get(
                'checks',
                { _id: initCheckId },
                {
                    populate: 'baselineId,actualSnapshotId,diffId,test,suite,app,run',
                    limit: '1',
                    share: apikey,
                },
                'initial_check_for_check_details_modal',
            ),
            enabled: shouldFetchCheck,
            initialData: hasHydratedCachedCheck
                ? {
                    results: [cachedPreviewCheck],
                    page: 1,
                    limit: 1,
                    totalPages: 1,
                    totalResults: 1,
                    timestamp: String(Date.now()),
                }
                : undefined,
            staleTime: hasHydratedCachedCheck ? 10 * 1000 : 0,
            refetchInterval: (query) => {
                const check = query.state.data?.results?.[0] as unknown as
                    { diffId?: unknown; status?: string[]; triage?: { pending?: boolean } } | undefined;
                // poll while the diff is still being computed, OR while AI analysis is pending
                // (triage.pending) — so the verdict badge updates live without a reload
                const waitingForDiff = check && !check.diffId && check.status?.[0] !== 'new' && check.status?.[0] !== 'passed';
                const waitingForVerdict = check?.triage?.pending === true;
                if (waitingForDiff || waitingForVerdict) {
                    pollCountRef.current += 1;
                    const interval = Math.min(2000 * Math.pow(1.5, pollCountRef.current - 1), 10000);
                    return interval;
                }
                pollCountRef.current = 0;
                return false;
            },
            refetchOnWindowFocus: false,
        },
    );

    const checkData = review && initCheckId !== query.checkId ? undefined : checkQuery.data?.results[0];
    return (
        <Modal
            className="modal"
            opened={checkModalOpened}
            closeOnEscape={false}
            size="calc(100vw - 15px)"
            onClose={closeHandler}
            styles={{
                inner: {
                    padding: '8px 7px 48px',
                    alignItems: 'flex-start',
                },
                title: { width: '100%', paddingRight: 35 },
                content: {
                    padding: '20px 20px 10px',
                    maxHeight: 'none',
                },
                body: {
                    padding: 0,
                },
                overlay: {
                    backgroundColor: 'rgba(0, 0, 0, 0.75)',
                },
            }}
            withCloseButton={false}
        >
            {/* Close Button */}
            <ActionIcon
                data-test="close-check-detail-icon"
                style={{ position: 'fixed', right: 10, top: 10 }}
                variant="transparent"
                color="gray"
                onClick={closeHandler}
            >
                <IconX size={32} />
            </ActionIcon>

            {
                checkQuery.isLoading && !checkData
                    ? (
                        <Stack mt={60}>
                            <LoadingOverlay visible />
                            <Text>Loading the data</Text>
                        </Stack>
                    )
                    : checkQuery.isError
                        ? (
                            <Stack mt={40}>
                                <Text c="red">Error load the check data</Text>
                            </Stack>
                        )
                        : checkData
                            ? (
                                <Suspense fallback={<Stack mt={60}><LoadingOverlay visible /><Text>Loading check details...</Text></Stack>}>
                                    <CheckDetails
                                        key={checkData._id}
                                        review={review}
                                        initCheckData={checkData}
                                        checkQuery={checkQuery}
                                        closeHandler={closeHandler}
                                        relatedRendered={relatedRendered}
                                        testList={testList}
                                        apikey={apikey}
                                        initialSiblingChecks={cachedSiblingChecks}
                                    />
                                </Suspense>
                            )
                            : (
                                <Group mt={60}>
                                    Empty check data
                                </Group>
                            )

            }
        </Modal>
    );
}
