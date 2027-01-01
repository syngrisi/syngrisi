import * as React from 'react';
import { Button, Popover, Stack, Text } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import type { captureHints } from './getCaptureHints';

export function CaptureHints({ hints }: { hints: ReturnType<typeof captureHints> }) {
    const [opened, setOpened] = React.useState(false);

    React.useEffect(() => {
        if (!opened) return undefined;
        // Intercept Escape in capture phase so dismissing the hints popover does not
        // propagate to CheckModal's window keydown listener and close the whole check dialog.
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                event.stopImmediatePropagation();
                setOpened(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [opened]);

    if (!hints.length) return null;
    return (
        <Popover
            opened={opened}
            onChange={setOpened}
            closeOnEscape={false}
            width="min(340px, 88vw)"
            position="bottom-start"
            withinPortal
            trapFocus
            returnFocus
            withArrow
            shadow="md"
        >
            <Popover.Target>
                <Button
                    size="compact-sm"
                    variant="light"
                    color="orange"
                    data-check="capture-hints"
                    leftSection={<IconAlertCircle size={16} />}
                    onClick={() => setOpened((prev) => !prev)}
                >
                    {hints.length === 1 ? '1 hint' : hints.length + ' hints'}
                </Button>
            </Popover.Target>
            <Popover.Dropdown data-check="capture-hints-details" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
                <Stack gap="xs" tabIndex={-1} data-autofocus>
                    {hints.map(({ title, action }) => (
                        <div key={title}>
                            <Text fw={600} size="sm">{title}</Text>
                            <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{action}</Text>
                        </div>
                    ))}
                    <Text c="dimmed" size="xs">Review the difference before accepting. These hints do not change the result.</Text>
                </Stack>
            </Popover.Dropdown>
        </Popover>
    );
}
