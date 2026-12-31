import React from 'react';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import type { Project } from '@/types';
import { getBookStatus } from '../lib/bookStatus';

export const BookStatusCapsule: React.FC<{ project: Pick<Project, 'status' | 'chapter_count'> }> = ({ project }) => {
    const status = getBookStatus(project);
    if (!status) return null;
    return <StatusCapsule tone={status.tone}>{status.label}</StatusCapsule>;
};
