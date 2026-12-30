import * as React from 'react';
import { Button, Popover, Stack, Text } from '@mantine/core';
import { IconBulb } from '@tabler/icons-react';
import type { captureHints } from './getCaptureHints';

export function CaptureHints({ hints }: { hints: ReturnType<typeof captureHints> }) {
    if (!hints.length) return null;
    return (
        <Popover width="min(340px, 88vw)" position="bottom-start" withinPortal trapFocus returnFocus withArrow shadow="md">
            <Popover.Target>
                <Button
                    size="compact-sm"
                    variant="light"
                    color="orange"
                    data-check="capture-hints"
                    leftSection={<IconBulb size={16} />}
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
