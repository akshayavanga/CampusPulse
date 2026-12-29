export type Locale = 'en' | 'te';

export const LOCALE_STORAGE_KEY = 'campuspulse_locale';

export interface TranslationDictionary {
  brand: {
    name: string;
    subtitle: string;
    stack: string;
  };
  language: {
    label: string;
    english: string;
    telugu: string;
  };
  nav: {
    groups: {
      foundation: string;
      dashboards: string;
      communications: string;
      campus: string;
      account: string;
      administration: string;
    };
    items: {
      overview: string;
      schema: string;
      architecture: string;
      studentDashboard: string;
      organizerDashboard: string;
      facultyDashboard: string;
      adminDashboard: string;
      announcements: string;
      notices: string;
      alerts: string;
      events: string;
      communities: string;
      teams: string;
      documents: string;
      notifications: string;
      account: string;
      profile: string;
      security: string;
      adminUsers: string;
      adminAuditLogs: string;
    };
    openMenu: string;
    closeMenu: string;
    workspaceNavLabel: string;
    mobileDrawerLabel: string;
    breadcrumbLabel: string;
    notFound: string;
  };
  actions: {
    checkHealth: string;
    checking: string;
    retry: string;
    save: string;
    saving: string;
    cancel: string;
    close: string;
    create: string;
    publish: string;
    edit: string;
    delete: string;
    archive: string;
    acknowledge: string;
    resolve: string;
    register: string;
    withdraw: string;
    join: string;
    leave: string;
    apply: string;
    accept: string;
    reject: string;
    upload: string;
    download: string;
    markRead: string;
    markAllRead: string;
    signIn: string;
    signOut: string;
    refresh: string;
    clearFilters: string;
    exportCsv: string;
    viewDetails: string;
  };
  roles: {
    student: string;
    organizer: string;
    faculty: string;
    admin: string;
  };
  status: {
    loading: string;
    empty: string;
    error: string;
    active: string;
    resolved: string;
    archived: string;
    expiringSoon: string;
    expired: string;
    draft: string;
    published: string;
    cancelled: string;
    completed: string;
    registered: string;
    waitlisted: string;
    attended: string;
    recruiting: string;
    full: string;
    closed: string;
    pending: string;
    accepted: string;
    rejected: string;
    withdrawn: string;
    acknowledged: string;
    safe: string;
    needHelp: string;
    unread: string;
    all: string;
  };
  modules: {
    alerts: {
      title: string;
      subtitle: string;
      bannerLabel: string;
      severityLow: string;
      severityMedium: string;
      severityHigh: string;
      severityCritical: string;
      broadcastAlert: string;
      resolveAlert: string;
      complianceTitle: string;
      noActiveAlerts: string;
      noResolvedAlerts: string;
      campusWide: string;
      allYears: string;
      allRoles: string;
      titleLabel: string;
      titleTeLabel: string;
      messageLabel: string;
      messageTeLabel: string;
      instructionsLabel: string;
      instructionsTeLabel: string;
      severityLabel: string;
      departmentLabel: string;
      graduationYearLabel: string;
      roleLabel: string;
      departmentLockedHint: string;
      departmentRequiredWarning: string;
      ackStatusLabel: string;
      ackNoteLabel: string;
      resolutionNoteLabel: string;
      targetedCount: string;
      acknowledgedCount: string;
      pendingCount: string;
      complianceRate: string;
      noResponsesYet: string;
      viewAllAlerts: string;
      resolvedByLabel: string;
      broadcastSuccess: string;
      ackSuccess: string;
      resolveSuccess: string;
      responderNameHeader: string;
      acknowledgedAtHeader: string;
    };
    announcements: {
      title: string;
      subtitle: string;
      createTitle: string;
      editTitle: string;
      empty: string;
      searchPlaceholder: string;
      categoryLabel: string;
      categoryAll: string;
      pinnedLabel: string;
      pinAnnouncement: string;
      unreadOnlyLabel: string;
      pinnedOnlyLabel: string;
      titleLabel: string;
      titleTeLabel: string;
      bodyLabel: string;
      bodyTeLabel: string;
      departmentLabel: string;
      graduationYearLabel: string;
      publishedAtLabel: string;
      publishedAtHint: string;
      scheduledBadge: string;
      readBadge: string;
      unreadBadge: string;
      readCountLabel: string;
      markReadAction: string;
      campusWide: string;
      allYears: string;
      departmentLockedHint: string;
      departmentRequiredWarning: string;
      archiveConfirmTitle: string;
      archiveConfirmBody: string;
      publishSuccess: string;
      updateSuccess: string;
      archiveSuccess: string;
      markReadSuccess: string;
      authorLabel: string;
      publishedLabel: string;
    };
    notices: {
      title: string;
      subtitle: string;
      priorityLow: string;
      priorityNormal: string;
      priorityHigh: string;
      priorityUrgent: string;
      priorityLabel: string;
      empty: string;
      createTitle: string;
      editTitle: string;
      searchPlaceholder: string;
      pinnedLabel: string;
      pinNotice: string;
      requiresAckLabel: string;
      ackRequiredBadge: string;
      acknowledgeNotice: string;
      startsAtLabel: string;
      expiresAtLabel: string;
      bodyLabel: string;
      bodyTeLabel: string;
      deleteConfirmTitle: string;
      deleteConfirmBody: string;
      archiveConfirmTitle: string;
      archiveConfirmBody: string;
      publishSuccess: string;
      updateSuccess: string;
      archiveSuccess: string;
      deleteSuccess: string;
      ackSuccess: string;
      departmentLockedHint: string;
      departmentRequiredWarning: string;
      acknowledgementsCount: string;
    };
    events: {
      title: string;
      subtitle: string;
      upcoming: string;
      past: string;
      myRegistrations: string;
      attendanceTitle: string;
      empty: string;
    };
    communities: {
      title: string;
      subtitle: string;
      myCommunities: string;
      empty: string;
    };
    teams: {
      title: string;
      subtitle: string;
      openTeams: string;
      myTeams: string;
      myApplications: string;
      empty: string;
    };
    documents: {
      title: string;
      subtitle: string;
      uploadHint: string;
      maxSizeNotice: string;
      empty: string;
    };
    notifications: {
      title: string;
      subtitle: string;
      empty: string;
      unarchive: string;
      openLink: string;
      unreadSummary: string;
      typeAlert: string;
      typeNotice: string;
      typeAnnouncement: string;
      typeEvent: string;
      typeTeam: string;
      typeDocument: string;
      typeSystem: string;
      markAllSuccess: string;
      pollingNotice: string;
    };
    dashboards: {
      studentTitle: string;
      studentSubtitle: string;
      organizerTitle: string;
      organizerSubtitle: string;
      facultyTitle: string;
      facultySubtitle: string;
      adminTitle: string;
      adminSubtitle: string;
      unreadAnnouncements: string;
      unreadNotifications: string;
      activeAlerts: string;
      upcomingEvents: string;
      pendingActions: string;
      pendingAcknowledgements: string;
      recentAnnouncements: string;
      activeNotices: string;
      recentNotifications: string;
      upcomingEventsSection: string;
      managedCommunities: string;
      managedEvents: string;
      eventsSummary: string;
      registrationsSummary: string;
      capacityUtilization: string;
      unlimitedCapacity: string;
      draftEvents: string;
      publishedEvents: string;
      cancelledEvents: string;
      completedEvents: string;
      registeredCount: string;
      waitlistedCount: string;
      attendedCount: string;
      membersCount: string;
      attendanceNeeded: string;
      departmentScope: string;
      filterDepartmentLabel: string;
      allDepartments: string;
      applyFilter: string;
      departmentUnassignedWarning: string;
      authoredAnnouncements: string;
      authoredNotices: string;
      authoredAlerts: string;
      ackSummariesTitle: string;
      noticeComplianceTitle: string;
      alertComplianceTitle: string;
      usersSummaryTitle: string;
      activeUsers: string;
      inactiveUsers: string;
      roleDistribution: string;
      communicationsOverview: string;
      communitiesOverview: string;
      eventsOverview: string;
      recentAuditActivity: string;
      criticalActive: string;
      highActive: string;
      resolvedAlerts: string;
      publicCommunities: string;
      requiresAckActive: string;
      expiredNotices: string;
      pinnedAnnouncements: string;
      noAnnouncements: string;
      noNotices: string;
      noAlerts: string;
      noEvents: string;
      noCommunities: string;
      noNotifications: string;
      noPendingAcks: string;
      noComplianceItems: string;
      noAuditActivity: string;
      readSummaryNote: string;
      pendingModulesNote: string;
      quickLinksTitle: string;
      viewAll: string;
      goToUsers: string;
      goToAuditLogs: string;
      ackRequired: string;
      acknowledged: string;
      openAnnouncements: string;
      openNotices: string;
      openAlerts: string;
      openNotifications: string;
      compliancePendingLabel: string;
      eligibleUsersLabel: string;
      teamApplicationsPendingNote: string;
      managementRoleLabel: string;
    };
    accessDenied: {
      title: string;
      descriptionPrefix: string;
      descriptionSuffix: string;
      goToProfile: string;
      backToOverview: string;
    };
    migrationBanner: {
      title: string;
      description: string;
    };
  };
}

/**
 * Selects localized dynamic content with automatic fallback to English
 * when optional Telugu text is null, undefined, or whitespace-only.
 */
export function localizedField(
  locale: Locale,
  englishValue: string,
  teluguValue?: string | null,
): string {
  if (locale === 'te' && typeof teluguValue === 'string' && teluguValue.trim().length > 0) {
    return teluguValue;
  }
  return englishValue;
}

export function isValidLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'te';
}
