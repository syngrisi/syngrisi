/* eslint-disable no-underscore-dangle,react/jsx-one-expression-per-line,prefer-arrow-callback,max-len,react/jsx-indent */
import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fabric } from 'fabric';
import { Button, Text, Group, Loader, Stack, Box } from '@mantine/core';
import { useDisclosure, useDocumentTitle, useHotkeys } from '@mantine/hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MainView } from '@index/components/Tests/Table/Checks/CheckDetails/Canvas/mainView';
import { createImageAndWaitForLoad, imageFromUrl, imageFromElement } from '@index/components/Tests/Table/Checks/CheckDetails/Canvas/helpers';
import { GenericService, ChecksService, imagePreloadService, TriageService } from '@shared/services';
import { http } from '@shared/lib/http';
import { errorMsg, successMsg } from '@shared/utils/utils';
import type { DOMRect } from '@shared/interfaces/IRCA';
import config from '@config';
import { RelatedChecksContainer } from '@index/components/Tests/Table/Checks/CheckDetails/RelatedChecks/RelatedChecksContainer';
import { useParams } from '@hooks/useParams';
import { Toolbar } from '@index/components/Tests/Table/Checks/CheckDetails/Toolbar/Toolbar';
import { captureHints, type CaptureBaseline } from './getCaptureHints';
import { Header } from '@index/components/Tests/Table/Checks/CheckDetails/Header';
import { Canvas } from '@index/components/Tests/Table/Checks/CheckDetails/Canvas/Canvas';
import { log } from '@shared/utils/Logger';
import { RCAPanel, useRCA } from '@index/components/Tests/Table/Checks/CheckDetails/RCA';

import type { ReviewSession } from '../CheckModal';

const inlineStyles = {
    zoomButtonsWrapper: {
        // Note: media query handled via CSS or responsive props
    } as React.CSSProperties,
    checkPathFragment: {
        textOverflow: 'ellipsis',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
    } as React.CSSProperties,
};

interface Props {
    review?: ReviewSession,
    initCheckData: any, // initially open check by clicking from table (not from related panel)
    checkQuery: any,
    closeHandler: any,
    relatedRendered?: boolean,
    testList?: any[],
    apikey?: string,
    initialSiblingChecks?: any[],
}

export function CheckDetails({
    review,
    initCheckData,
    checkQuery,
    closeHandler,
    relatedRendered = true,
    testList = [],
    apikey,
    initialSiblingChecks = [],
}: Props) {
    useDocumentTitle(initCheckData?.name);
    const canvasElementRef = useRef<HTMLDivElement>(null);
    const canvasContainerRef = useRef<HTMLDivElement>(null);
    const { query, setQuery } = useParams();
    const queryClient = useQueryClient();
    const classes = inlineStyles;
    const [mainView, setMainView] = useState<MainView | null>(null);
    const [isDirty, setIsDirty] = useState(false);
    
    // RCA Panel Resizing State
    const [rcaPanelWidth, setRcaPanelWidth] = useState(500);
    const [isResizing, setIsResizing] = useState(false);
    const startXRef = useRef(0);
    const startWidthRef = useRef(0);

    const [relatedActiveCheckId, setRelatedActiveCheckId] = useState<string>(initCheckData._id);
    const [relatedChecksOpened, relatedChecksHandler] = useDisclosure(relatedRendered);

    const currentCheck = initCheckData;
    const textLoader = <Loader size="xs" color="blue" variant="dots" />;

    // Parse the check result JSON exactly once; malformed JSON must not crash
    // the whole view (there is no error boundary at this level).
    const parsedCheckResult = useMemo<any>(() => {
        if (!currentCheck?.result) return null;
        try {
            return JSON.parse(currentCheck.result);
        } catch (e) {
            log.warn(`[CheckDetails] Failed to parse check result JSON: ${e}`);
            return null;
        }
    }, [currentCheck?.result]);

    // Fetch baseline document to get the correct baselineId (needed for RCA)
    // Note: currentCheck.baselineId._id is the Snapshot ID, not Baseline document ID!
    const baselineQuery = useQuery({
        queryKey: [
            'baseline_by_snapshot_id',
            currentCheck?.baselineId?._id,
        ],
        queryFn: () => GenericService.get(
            'baselines',
            { snapshootId: currentCheck?.baselineId?._id },
            {
                populate: 'app',
                limit: '1',
                includeUsage: 'true',
            },
            'baseline_by_snapshot_id',
        ),
        enabled: !!currentCheck?.baselineId?._id,
        refetchOnWindowFocus: false,
    });

    // Extract the actual Baseline document ID from the query result
    const baselineId = useMemo<string>(() => {
        if (baselineQuery.data?.results && baselineQuery.data?.results.length > 0) {
            return baselineQuery.data?.results[0]._id as string;
        }
        return '';
    }, [baselineQuery.data?.results]);

    const baselineData = useMemo(() => {
        if (baselineQuery.data?.results && baselineQuery.data?.results.length > 0) {
            return baselineQuery.data.results[0] as CaptureBaseline;
        }
        return null;
    }, [baselineQuery.data?.results]);

    const usageCount = useMemo<number>(() => {
        if (baselineQuery.data?.results && baselineQuery.data?.results.length > 0) {
            return Number(baselineQuery.data?.results[0].usageCount) || 0;
        }
        return 0;
    }, [baselineQuery.data?.timestamp]);

    const toleranceThreshold = useMemo<number>(() => {
        // Priority: applied threshold from check result (reflects actual comparison) > baseline setting
        const parsed = parsedCheckResult;
        if (parsed?.appliedToleranceThreshold !== undefined) {
            const value = Number(parsed.appliedToleranceThreshold);
            if (Number.isFinite(value) && value >= 0) return value;
        }
        if (baselineQuery.data?.results && baselineQuery.data?.results.length > 0) {
            const value = Number(baselineQuery.data?.results[0].toleranceThreshold || 0);
            return Number.isFinite(value) ? value : 0;
        }
        return 0;
    }, [baselineQuery.data?.timestamp, parsedCheckResult]);

    const toleranceSource = useMemo<'api' | 'baseline' | undefined>(() => {
        const parsed = parsedCheckResult;
        return parsed?.toleranceSource || undefined;
    }, [parsedCheckResult]);

    useEffect(() => {
        if (initCheckData?._id) {
            setRelatedActiveCheckId(initCheckData._id);
        }
    }, [initCheckData?._id]);

    const currentCheckSafe = useMemo(() => ({
        _id: currentCheck?._id,
        name: currentCheck?.name || '',
        status: currentCheck?.status || '',
        viewport: currentCheck?.viewport || '',
        os: currentCheck?.os || currentCheck?.os || '',
        browserFullVersion: currentCheck?.browserFullVersion || '',
        browserVersion: currentCheck?.browserVersion || '',
        browserName: currentCheck?.browserName || '',
        failReasons: currentCheck?.failReasons || '',
        result: currentCheck?.result || '{}',
        markedAs: currentCheck?.markedAs,
        markedByUsername: currentCheck?.markedByUsername,
        markedDate: currentCheck?.markedDate,
        app: { name: currentCheck?.app?.name || textLoader },
        suite: { name: currentCheck?.suite?.name || textLoader },
        test: {
            _id: currentCheck?.test?._id,
            name: currentCheck?.test?.name || textLoader,
        },
        actualSnapshotId: {
            createdDate: currentCheck?.actualSnapshotId?.createdDate,
            _id: currentCheck?.actualSnapshotId?._id,
            filename: currentCheck?.actualSnapshotId?.filename,
        },
        baselineId: {
            createdDate: currentCheck?.baselineId?.createdDate,
            _id: currentCheck?.baselineId?._id,
            filename: currentCheck?.baselineId?.filename,
        },
        diffId: {
            _id: currentCheck?.diffId?._id,
            filename: currentCheck?.diffId?.filename,
        },

        parsedResult: parsedCheckResult,
        // Add enriched flags for AcceptButton icon state
        isCurrentlyAccepted: currentCheck?.isCurrentlyAccepted,
        wasAcceptedEarlier: currentCheck?.wasAcceptedEarlier,
        triage: currentCheck?.triage,
    }), [currentCheck, parsedCheckResult, textLoader]);

    const [triageRunning, setTriageRunning] = useState(false);
    const [ignoringRcaRegion, setIgnoringRcaRegion] = useState(false);
    const handleRunTriage = async () => {
        if (!currentCheck?._id) return;
        setTriageRunning(true);
        try {
            await TriageService.runTriage(String(currentCheck._id), apikey);
            await checkQuery?.refetch?.();
        } catch (e) {
            log.error(`triage run failed: ${e}`);
        } finally {
            setTriageRunning(false);
        }
    };

    // `settings/public` returns an array of settings; GenericService.get is loosely
    // typed as IApiResult, so reinterpret it to the actual public-settings shape.
    const settingsQuery = useQuery({
        queryKey: ['settings-public'],
        queryFn: () => GenericService.get('settings/public') as unknown as Promise<{ name: string; value: unknown; enabled?: boolean }[]>,
        refetchOnWindowFocus: false,
        staleTime: 5 * 60 * 1000,
    });

    const isShareEnabled = useMemo(() => {
        if (!settingsQuery.data) return true;
        const setting = settingsQuery.data.find((s: any) => s.name === 'share_enabled');
        if (!setting) return true;
        // Check both: setting must be enabled AND its value must be "true"
        const valueIsTrue = setting.value === 'true' || setting.value === true;
        const isEnabled = setting.enabled !== false;
        return valueIsTrue && isEnabled;
    }, [settingsQuery.data]);

    const isRCAEnabled = useMemo(() => {
        if (!settingsQuery.data) return false;
        const setting = settingsQuery.data.find((s: any) => s.name === 'rca_enabled');
        if (!setting) return false;
        return setting.value === true || setting.value === 'true';
    }, [settingsQuery.data]);

    const currentCheckStatus = Array.isArray(currentCheck?.status) ? currentCheck.status[0] : currentCheck?.status;

    // RCA (Root Cause Analysis) hook — preloads DOM diff silently on failed checks when RCA is enabled
    // so Capture Hints can immediately surface DOM font-family changes without opening the RCA sidebar.
    const rca = useRCA({
        checkId: initCheckData?._id || null,
        baselineId: baselineId || null,
        shareToken: query.share || undefined,
        autoAnalyze: Boolean(isRCAEnabled && currentCheckStatus === 'failed' && initCheckData?._id && baselineId),
    });

    const handleIgnoreRegionAndRecompare = async (rect: DOMRect) => {
        if (!baselineId || !currentCheck?._id || !mainView) return;
        setIgnoringRcaRegion(true);
        try {
            const [vpW] = String(currentCheck?.viewport || '').split('x').map(Number);
            const imgW = mainView.actualImage?.width || mainView.expectedImage?.width || 0;
            const imgH = mainView.actualImage?.height || mainView.expectedImage?.height || 0;
            const scale = (imgW > 0 && Number.isFinite(vpW) && vpW > 0) ? (imgW / vpW) : 1;
            const pad = Math.max(2, Math.round(2 * scale));

            const left = Math.max(0, Math.round(rect.x * scale) - pad);
            const top = Math.max(0, Math.round(rect.y * scale) - pad);
            const rawRight = Math.round((rect.x + rect.width) * scale) + pad;
            const rawBottom = Math.round((rect.y + rect.height) * scale) + pad;
            const right = imgW > 0 ? Math.min(imgW, rawRight) : rawRight;
            const bottom = imgH > 0 ? Math.min(imgH, rawBottom) : rawBottom;
            const coef = parseFloat(String(mainView.coef)) || 1;

            mainView.addIgnoreRegion({
                name: 'ignore_rect',
                left: left / coef,
                top: top / coef,
                width: Math.max(1, (right - left) / coef),
                height: Math.max(1, (bottom - top) / coef),
                strokeWidth: 0,
                noSelect: true,
            });
            mainView.canvas.renderAll();

            const regionsData = mainView.getRegionsData();
            const headers: Record<string, string> = {};
            if (apikey) headers.apikey = apikey;
            const saveResp = await http.put(
                `${config.baseUri}/v1/baselines/${baselineId}`,
                {
                    id: baselineId,
                    ignoreRegions: regionsData.ignoreRegions,
                    boundRegions: regionsData.boundRegions,
                },
                { headers },
                'CheckDetails.ignoreRcaRegion',
            );
            if (!saveResp.ok) {
                throw new Error(`Failed to save ignore region (${saveResp.status})`);
            }
            mainView.snapshotRegions = JSON.stringify(regionsData);

            await ChecksService.recompareCheck({ id: String(currentCheck._id), apikey });
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['baseline_by_snapshot_id', currentCheck?.baselineId?._id] }),
                queryClient.invalidateQueries({ queryKey: ['check_for_modal', currentCheck._id], exact: true }),
                queryClient.invalidateQueries({ queryKey: ['preview_checks', currentTestId], exact: true }),
            ]);
            await checkQuery?.refetch?.();
            successMsg({ message: 'Element ignored and check recompared' });
        } catch (e) {
            log.error(`[CheckDetails] Failed to ignore RCA region and recompare: ${e}`);
            errorMsg({ error: 'Failed to ignore element region and recompare' });
        } finally {
            setIgnoringRcaRegion(false);
        }
    };

    // Hotkey for RCA toggle (D key)
    useHotkeys([['d', () => rca.toggle()]]);

    const isTriageEnabled = useMemo(() => {
        if (!settingsQuery.data) return false;
        const setting = settingsQuery.data.find((s: any) => s.name === 'ai_triage_enabled');
        if (!setting) return false;
        return setting.value === true || setting.value === 'true';
    }, [settingsQuery.data]);

    // Navigation Logic
    const hasInitialSiblingChecks = initialSiblingChecks.length > 0
        && initialSiblingChecks.some((item) => item?._id === currentCheck?._id);

    const siblingChecksQuery = useQuery({
        queryKey: ['sibling_checks', currentCheck?.test?._id],
        queryFn: () => GenericService.get(
            'checks',
            { test: currentCheck?.test?._id },
            {
                limit: '0',
                sortBy: 'CreatedDate',
                sortOrder: -1,
                share: apikey,
            },
            'sibling_checks_for_nav'
        ),
        enabled: !review && !!currentCheck?.test?._id && !hasInitialSiblingChecks,
        refetchOnWindowFocus: false,
        initialData: hasInitialSiblingChecks
            ? {
                results: initialSiblingChecks,
                page: 1,
                limit: initialSiblingChecks.length || 1,
                totalPages: 1,
                totalResults: initialSiblingChecks.length,
                timestamp: String(Date.now()),
            }
            : undefined,
        staleTime: hasInitialSiblingChecks ? 10 * 1000 : 0,
    });
    const siblingChecks = useMemo(() => {
        if (review) return review.items;
        const checks = siblingChecksQuery.data?.results || [];
        const getTimestamp = (item: any) => {
            const value = item?.createdDate ?? item?.CreatedDate;
            const parsed = Number(new Date(value).getTime());
            if (Number.isFinite(parsed)) {
                return parsed;
            }
            return 0;
        };
        return [...checks].sort((a, b) => {
            const timeA = getTimestamp(a);
            const timeB = getTimestamp(b);
            if (timeA === timeB) {
                const idA = String(a?._id ?? a?.id ?? '');
                const idB = String(b?._id ?? b?.id ?? '');
                return idA.localeCompare(idB);
            }
            return timeA - timeB;
        });
    }, [review, siblingChecksQuery.data?.results]);
    const currentCheckIndex = siblingChecks.findIndex((c: any) => c._id === currentCheck._id);
    const currentTestId = String(currentCheck?.test?._id || currentCheck?.test?.id || currentCheck?.test || '');
    const currentTestIndex = testList.findIndex((t: any) => {
        const candidateIds = [t?._id, t?.id].filter(Boolean).map((value) => String(value));
        return candidateIds.includes(currentTestId);
    });

    const handleNavigateCheck = (direction: 'prev' | 'next') => {
        if (review?.pending || !siblingChecks.length || currentCheckIndex < 0) return;

        if (mainView?.isDirty() && !window.confirm('You have unsaved changes. Are you sure you want to leave?')) {
            return;
        }

        const targetIndex = direction === 'prev' ? currentCheckIndex - 1 : currentCheckIndex + 1;
        if (targetIndex >= 0 && targetIndex < siblingChecks.length) {
            setQuery({ checkId: siblingChecks[targetIndex]._id });
        }
    };

    useHotkeys(review ? [
        ['j', () => handleNavigateCheck('next')],
        ['k', () => handleNavigateCheck('prev')],
    ] : []);

    const reviewable = currentCheck.status?.[0] === 'failed'
        ? currentCheck.markedAs !== 'bug'
        : currentCheck.status?.[0] === 'new' && !currentCheck.markedAs;
    const decide = (action: 'accepted' | 'bug') => {
        if (!review || review.pending || currentCheckIndex < 0 || !reviewable) return;
        if (mainView?.isDirty() && !window.confirm('Discard unsaved region edits and continue?')) return;
        review.decide(currentCheck._id, action, currentCheck.actualSnapshotId?._id);
    };

    const handleNavigateTest = async (direction: 'prev' | 'next') => {
        if (!testList || !testList.length) return;

        if (mainView?.isDirty() && !window.confirm('You have unsaved changes. Are you sure you want to leave?')) {
            return;
        }

        const targetTestIndex = direction === 'prev' ? currentTestIndex - 1 : currentTestIndex + 1;

        if (targetTestIndex >= 0 && targetTestIndex < testList.length) {
            const targetTest = testList[targetTestIndex];
            const targetTestId = targetTest._id || targetTest.id;

            const checks = await GenericService.get(
                'checks',
                { test: targetTestId },
                {
                    limit: '1',
                    sortBy: 'CreatedDate',
                    sortOrder: -1,
                    share: apikey,
                },
                'first_check_for_nav'
            );

            if (checks.results && checks.results.length > 0) {
                const targetCheckId = checks.results[0]._id || checks.results[0].id;
                if (targetCheckId) {
                    await queryClient.prefetchQuery({
                        queryKey: ['check_for_modal', targetCheckId],
                        queryFn: () => GenericService.get(
                            'checks',
                            { _id: targetCheckId },
                            {
                                populate: 'baselineId,actualSnapshotId,diffId,test,suite,app,run',
                                limit: '1',
                                share: apikey,
                            },
                            'prefetch_check_for_test_navigation',
                        ),
                    });
                    setQuery({ checkId: targetCheckId });
                }
            }
        }
    };

    // Helper function to load images
    const loadImages = async () => {
        // Build image URLs (without query params for cache lookup)
        let expectedImgSrcBase = `${config.baseUri}/snapshoots/${currentCheck?.baselineId?.filename}`;
        let actualImgSrcBase = `${config.baseUri}/snapshoots/${currentCheck?.actualSnapshotId?.filename}`;
        let diffImgSrcBase = currentCheck?.diffId?.filename
            ? `${config.baseUri}/snapshoots/${currentCheck?.diffId?.filename}`
            : null;

        if (apikey) {
            expectedImgSrcBase += `?share=${apikey}`;
            actualImgSrcBase += `?share=${apikey}`;
            if (diffImgSrcBase) diffImgSrcBase += `?share=${apikey}`;
        }

        // Try to get from preload cache first, fallback to loading
        let expectedImg = imagePreloadService.getPreloadedImage(expectedImgSrcBase);
        let actualImg = imagePreloadService.getPreloadedImage(actualImgSrcBase);

        const expectedCacheHit = !!expectedImg;
        const actualCacheHit = !!actualImg;

        if (expectedCacheHit && actualCacheHit) {
            log.debug('[CheckDetails] Using preloaded images from cache');
        } else {
            log.debug(`[CheckDetails] Loading images (expected: ${expectedCacheHit ? 'HIT' : 'MISS'}, actual: ${actualCacheHit ? 'HIT' : 'MISS'})`);
        }

        // Load images that are not in cache
        if (!expectedImg) {
            expectedImg = await createImageAndWaitForLoad(expectedImgSrcBase) as HTMLImageElement;
            imagePreloadService.storeImage(expectedImgSrcBase, expectedImg);
        }

        if (!actualImg) {
            actualImg = await createImageAndWaitForLoad(actualImgSrcBase) as HTMLImageElement;
            imagePreloadService.storeImage(actualImgSrcBase, actualImg);
        }

        // Convert HTMLImageElement to fabric.Image
        const expectedImage = imageFromElement(expectedImg);
        const actualImage = imageFromElement(actualImg);

        // Handle diff image
        let diffImage: fabric.Image | null = null;
        if (diffImgSrcBase) {
            let diffImg = imagePreloadService.getPreloadedImage(diffImgSrcBase);
            if (diffImg) {
                log.debug('[CheckDetails] Using preloaded diff image from cache');
                diffImage = imageFromElement(diffImg);
            } else {
                log.debug('[CheckDetails] Loading diff image (cache miss)');
                diffImg = await createImageAndWaitForLoad(diffImgSrcBase) as HTMLImageElement;
                imagePreloadService.storeImage(diffImgSrcBase, diffImg);
                diffImage = imageFromElement(diffImg);
            }
        }

        return { expectedImage, actualImage, diffImage };
    };

    // Initialize mainView once on mount
    useEffect(() => {
        let isMounted = true;

        const initMV = async () => {
            fabric.Object.prototype.objectCaching = false;

            const { expectedImage, actualImage, diffImage } = await loadImages();
            if (!isMounted) return;

            const actual = currentCheck.actualSnapshotId || null;
            if (canvasContainerRef.current) {
                canvasContainerRef.current.style.height = `${MainView.calculateExpectedCanvasViewportAreaSize().height - 1}px`;
            }

            const MV = new MainView(
                {
                    canvasId: '2d',
                    canvasElementWidth: canvasElementRef.current?.clientWidth ?? 0,
                    canvasElementHeight: canvasElementRef.current?.clientHeight ?? 0,
                    expectedImage,
                    actualImage,
                    diffImage,
                    actual,
                },
            );
            // @ts-ignore - set window.mainView for E2E tests
            window.mainView = MV;
            setMainView(MV);
        };

        initMV();

        // Cleanup on unmount
        return () => {
            isMounted = false;
            setMainView((prev) => {
                if (prev) {
                    prev.destroyAllViews();
                    prev.canvas.clear();
                    prev.canvas.dispose();
                }
                return null;
            });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // Only on mount/unmount

    // Update images when check changes (navigation) - reuse existing canvas
    useEffect(() => {
        if (!mainView || !currentCheck?._id) return;

        let isMounted = true;

        const updateCheckImages = async () => {
            log.debug('[CheckDetails] Navigation: updating images without recreating canvas');

            const { expectedImage, actualImage, diffImage } = await loadImages();
            if (!isMounted) return;

            const actual = currentCheck.actualSnapshotId || null;

            // Check if canvas needs resize (different viewport)
            const newWidth = canvasElementRef.current?.clientWidth;
            const newHeight = canvasElementRef.current?.clientHeight;
            if (newWidth && newHeight && mainView.needsCanvasResize(newWidth, newHeight)) {
                log.debug('[CheckDetails] Resizing canvas for new viewport');
                mainView.resizeCanvas(newWidth, newHeight);
            }

            // Update images without recreating canvas
            await mainView.updateImages({
                expectedImage,
                actualImage,
                diffImage,
                actual,
            });

            // @ts-ignore - update window.mainView for E2E tests
            window.mainView = mainView;
        };

        updateCheckImages();

        return () => {
            isMounted = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentCheck?._id, currentCheck?.diffId?._id, currentCheck?.status?.[0]]); // Refresh on check navigation or recompare

    // Sync window.mainView with React state for E2E tests
    useEffect(function syncWindowMainView() {
        if (mainView) {
            // @ts-ignore - window.mainView is used by E2E tests
            window.mainView = mainView;
        }
    }, [mainView]);

    useEffect(function afterMainViewCreatedHandleRegions() {
        if (!baselineId) return;
        if (mainView) {
            mainView.getSnapshotIgnoreRegionsDataAndDrawRegions(baselineId, baselineData);
        }
    }, [
        mainView,
        baselineId,
        baselineData,
    ]);

    // Sync RCA overlay with MainView
    useEffect(function syncRCAWithMainView() {
        if (!mainView) return;

        // Set callbacks for RCA overlay events
        mainView.setRCACallbacks({
            onElementHover: (node) => {
                rca.setHoveredElement(node);
            },
            onElementClick: (node, change) => {
                if (change) {
                    rca.selectChange(change);
                }
                rca.selectElement(node);
            },
        });

        // Enable/disable overlay based on RCA state
        if (rca.state.isEnabled && rca.state.actualDom && rca.state.diffResult) {
            mainView.enableRCAOverlay(
                rca.state.actualDom,
                rca.state.baselineDom,
                rca.state.diffResult.changes,
                rca.state.isWireframeEnabled
            );
        } else {
            mainView.disableRCAOverlay();
        }
    }, [
        mainView,
        rca.state.isEnabled,
        rca.state.actualDom,
        rca.state.baselineDom,
        rca.state.diffResult,
        rca.state.isWireframeEnabled,
    ]);

    // Sync wireframe state
    useEffect(function syncRCAWireframe() {
        if (!mainView || !rca.state.isEnabled) return;
        mainView.toggleRCAWireframe(rca.state.isWireframeEnabled);
    }, [mainView, rca.state.isEnabled, rca.state.isWireframeEnabled]);

    // Highlight selected change on canvas
    useEffect(function highlightSelectedRCAChange() {
        if (!mainView || !rca.state.isEnabled) return;
        mainView.highlightRCAChange(rca.state.selectedChange);
    }, [mainView, rca.state.isEnabled, rca.state.selectedChange]);

    // Handle dirty state updates from canvas events
    useEffect(() => {
        if (!mainView?.canvas) return;

        const updateDirtyState = () => {
            setIsDirty(mainView.isDirty());
        };

        const events = {
            'object:added': updateDirtyState,
            'object:removed': updateDirtyState,
            'object:modified': updateDirtyState,
            'selection:updated': updateDirtyState, // Maybe not needed for dirty state but good for consistency
        };

        // @types/fabric lacks the object-map overload for `on` (present at runtime and for `off`),
        // so register each handler individually.
        Object.entries(events).forEach(([name, handler]) => mainView.canvas.on(name, handler));

        return () => {
            mainView.canvas.off(events);
        };
    }, [mainView]);

    // Handle resize when RCA panel toggles or resizes
    useEffect(() => {
        if (!mainView || !canvasElementRef.current) return;

        // Small timeout to allow layout to update
        const timer = setTimeout(() => {
            const el = canvasElementRef.current;
            if (!el) return;
            const newWidth = el.clientWidth;
            const newHeight = el.clientHeight;
            if (mainView.needsCanvasResize(newWidth, newHeight)) {
                mainView.resizeCanvas(newWidth, newHeight);
            }
        }, 50);

        return () => clearTimeout(timer);
    }, [mainView, rca.state.isPanelOpen, rcaPanelWidth]);

    // Handle mouse events for resizing RCA Panel
    useEffect(() => {
        if (!isResizing) return;

        const handleMouseMove = (e: MouseEvent) => {
            // Calculate new width relative to right edge:
            // Mouse moving to left (smaller clientX) -> wider panel
            const deltaX = startXRef.current - e.clientX;
            const newWidth = Math.max(300, startWidthRef.current + deltaX);
            // Cap width to not cover the entire screen (e.g., leave 300px for canvas)
            const maxWidth = window.innerWidth - 300;
            setRcaPanelWidth(Math.min(newWidth, maxWidth));
        };

        const handleMouseUp = () => {
            setIsResizing(false);
            // Enable text selection and pointer events on canvas again
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isResizing]);

    // Native window alert for closing tab/window
    useEffect(() => {
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            if (isDirty) {
                e.preventDefault();
                e.returnValue = '';
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [isDirty]);

    return (
        <Group style={{ width: '96vw' }} gap={4}>
            <style>{`.syngrisi-rca-resize-handle:hover { background-color: var(--mantine-color-blue-5) !important; }`}</style>
            <Stack style={{ width: '100%' }}>
                {review && (
                    <Group gap="sm" mr={36} data-review-id={currentCheck._id}>
                        <Text size="sm" fw={600}>Review Queue · {currentCheckIndex + 1} / {siblingChecks.length}</Text>
                        <Button size="xs" variant="default" disabled={review.pending || currentCheckIndex <= 0}
                            onClick={() => handleNavigateCheck('prev')}>Previous · K</Button>
                        <Button size="xs" variant="default" disabled={review.pending || currentCheckIndex >= siblingChecks.length - 1}
                            onClick={() => handleNavigateCheck('next')}>Skip · J</Button>
                        <Button size="xs" color="red" variant="light" disabled={!mainView || review.pending || !reviewable}
                            onClick={() => decide('bug')}>Mark as bug</Button>
                        <Button size="xs" color="teal" disabled={!mainView || review.pending || !reviewable || !currentCheck.actualSnapshotId?._id}
                            onClick={() => decide('accepted')}>Accept baseline</Button>
                    </Group>
                )}
                {/* Header */}
                <Header
                    classes={classes}
                    currentCheck={currentCheckSafe}
                    hints={captureHints(
                        currentCheck, baselineData, parsedCheckResult,
                        rca.state.analyzedCheckId === currentCheck._id && !rca.state.isLoading && !rca.state.error
                            ? rca.state.diffResult?.changes : undefined,
                    )}
                    toleranceThreshold={toleranceThreshold}
                    toleranceSource={toleranceSource}
                />
                {/* Toolbar */}
                <Toolbar
                    inReview={!!review}
                    mainView={mainView}
                    checkQuery={checkQuery}
                    curCheck={currentCheckSafe}
                    initCheckData={initCheckData}
                    classes={classes}
                    baselineId={baselineId}
                    baselineData={baselineData}
                    usageCount={usageCount}
                    closeHandler={closeHandler}
                    onNavigateCheck={handleNavigateCheck}
                    onNavigateTest={handleNavigateTest}
                    isFirstCheck={currentCheckIndex <= 0}
                    isLastCheck={currentCheckIndex === siblingChecks.length - 1}
                    isFirstTest={currentTestIndex <= 0}
                    isLastTest={!!review || currentTestIndex === testList.length - 1}
                    navigationReady={!siblingChecksQuery.isLoading && siblingChecks.length > 0 && currentCheckIndex >= 0}
                    rcaEnabled={rca.state.isEnabled}
                    isRCAFeatureEnabled={isRCAEnabled}
                    onToggleRCA={rca.toggle}
                    isShareEnabled={isShareEnabled}
                    apikey={apikey}
                    onRunTriage={isTriageEnabled ? handleRunTriage : undefined}
                    triageRunning={triageRunning}
                />

                <Group
                    gap={4}
                    align="stretch"
                    style={{ width: '100%' }}
                    wrap="nowrap"
                >
                    {/* Related checks */}
                    {relatedRendered && (
                        <RelatedChecksContainer
                            currentCheck={initCheckData}
                            opened={relatedChecksOpened}
                            handler={relatedChecksHandler}
                            activeCheckId={relatedActiveCheckId}
                            setActiveCheckId={setRelatedActiveCheckId}
                        />
                    )}

                    {/* Canvas container with split view for RCA panel */}
                    <Box
                        ref={canvasContainerRef}
                        style={{
                            flex: 1, display: 'flex', minWidth: 0, position: 'relative', overflow: 'hidden',
                        }}
                    >
                        <Box style={{
                            flex: 1, position: 'relative', minWidth: 0, overflow: 'hidden',
                        }}
                        >
                            <Canvas
                                canvasElementRef={canvasElementRef}
                                isRelatedOpened={relatedRendered && relatedChecksOpened}
                                isLoading={!mainView}
                            />
                        </Box>

                        {/* RCA Panel - positioned as side panel */}
                        {rca.state.isPanelOpen && (
                            <>
                                {/* Resize Handle */}
                                <Box
                                    data-test="rca-panel-resize-handle"
                                    className="syngrisi-rca-resize-handle"
                                    onMouseDown={(e: React.MouseEvent) => {
                                        e.preventDefault();
                                        setIsResizing(true);
                                        startXRef.current = e.clientX;
                                        startWidthRef.current = rcaPanelWidth;
                                        // Disable text selection and change cursor globally while dragging
                                        document.body.style.userSelect = 'none';
                                        document.body.style.cursor = 'col-resize';
                                    }}
                                    style={{
                                        width: '4px',
                                        cursor: 'col-resize',
                                        backgroundColor: isResizing ? 'var(--mantine-color-blue-6)' : 'transparent',
                                        borderLeft: '1px solid var(--mantine-color-dark-4)',
                                        zIndex: 10,
                                        transition: 'background-color 0.2s',
                                        flexShrink: 0,
                                    }}
                                />
                                <Box
                                    data-test="rca-panel-container"
                                    style={{
                                        width: `${rcaPanelWidth}px`,
                                        flexShrink: 0,
                                        backgroundColor: 'light-dark(var(--mantine-color-white), var(--mantine-color-dark-7))',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        overflow: 'hidden',
                                    }}
                                >
                                    <RCAPanel
                                        isLoading={rca.state.isLoading}
                                        error={rca.state.error}
                                        diffResult={rca.state.diffResult}
                                        selectedChange={rca.state.selectedChange}
                                        selectedElement={rca.state.selectedElement}
                                        onSelectChange={rca.selectChange}
                                        onClose={rca.disable}
                                        isWireframeEnabled={rca.state.isWireframeEnabled}
                                        onToggleWireframe={rca.toggleWireframe}
                                        canIgnoreRegion={Boolean(baselineId && mainView && currentCheckStatus === 'failed')}
                                        ignoringRegion={ignoringRcaRegion}
                                        onIgnoreRegionAndRecompare={handleIgnoreRegionAndRecompare}
                                    />
                                </Box>
                            </>
                        )}
                    </Box>
                </Group>
            </Stack>
        </Group>
    );
}
