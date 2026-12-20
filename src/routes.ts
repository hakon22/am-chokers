export const serverHost = process.env.NODE_ENV === 'production' && process.env.DB !== 'LOCAL' ? process.env.NEXT_PUBLIC_PRODUCTION_HOST : `${process.env.NEXT_PUBLIC_SERVER_HOST}` || `http://192.168.0.219:${process.env.NEXT_PUBLIC_PORT ?? 3001}`;
const apiPath = process.env.NEXT_PUBLIC_API_PATH ?? '/api';

interface ServerClientInterface {
  isServer?: boolean;
}

export const catalogPath = '/catalog';
const profilePath = '/profile';
const adminPath = '/admin';
const telegramPath = '/telegram';

export const routes = {
  // pages
  page: {
    base: {
      homePage: '/',
      loginPage: '/login',
      signupPage: '/signup',
      profilePage: profilePath,
      recoveryPage: '/recovery',
      aboutBrandPage: '/about-brand',
      jewelryCarePage: '/jewelry-care',
      contactsPage: '/contacts',
      deliveryPage: '/delivery',
      cartPage: '/cart',
      privacyPolicy: '/privacy-policy',
      offerAgreement: '/offer-agreement',
      catalog: catalogPath,
    },
    profile: {
      personalData: [profilePath, 'personal'].join('/'),
      orderHistory: [profilePath, 'orders'].join('/'),
      favorites: [profilePath, 'favorites'].join('/'),
      myReviews: [profilePath, 'reviews'].join('/'),
      settings: [profilePath, 'settings'].join('/'),
    },
    admin: {
      newItem: [adminPath, 'item'].join('/'),
      itemList: [adminPath, 'item', 'list'].join('/'),
      itemGroupsControl: [adminPath, 'groups'].join('/'),
      itemCollectionsControl: [adminPath, 'collections'].join('/'),
      allOrders: [adminPath, 'orders'].join('/'),
      moderationOfReview: [adminPath, 'reviews'].join('/'),
      promotionalCodes: [adminPath, 'promotionals'].join('/'),
      kits: [adminPath, 'kits'].join('/'),
      compositionsControl: [adminPath, 'compositions'].join('/'),
      colorsControl: [adminPath, 'colors'].join('/'),
      cartReport: [adminPath, 'reports', 'cart'].join('/'),
      messageReport: [adminPath, 'reports', 'message'].join('/'),
      userList: [adminPath, 'user', 'list'].join('/'),
      userCard: [adminPath, 'user'].join('/'),
      deferredPublication: [adminPath, 'deferred-publications'].join('/'),
      adminSettings: [adminPath, 'settings'].join('/'),
      metricaReport: [adminPath, 'reports', 'metrica'].join('/'),
      salesReport: [adminPath, 'reports', 'sales'].join('/'),
      tryOnReport: [adminPath, 'reports', 'try-on'].join('/'),
      banners: [adminPath, 'banners'].join('/'),
    },
    telegram: {
      root: telegramPath,
      orders: [telegramPath, 'orders'].join('/'),
      order: (id?: number) => [telegramPath, 'orders', id ?? ':id'].join('/'),
      adminOrders: [telegramPath, 'admin', 'orders'].join('/'),
      adminOrder: (id?: number) => [telegramPath, 'admin', 'orders', id ?? ':id'].join('/'),
    },
  },

  // user
  user: {
    login: [apiPath, 'user', 'login'].join('/'),
    signup: [apiPath, 'user', 'signup'].join('/'),
    logout: [apiPath, 'user', 'logout'].join('/'),
    recoveryPassword: [apiPath, 'user', 'recovery-password'].join('/'),
    updateTokens: [apiPath, 'user', 'update-tokens'].join('/'),
    confirmPhone: [apiPath, 'user', 'confirm-phone'].join('/'),
    changeUserProfile: [apiPath, 'user', 'change-user-profile'].join('/'),
    unlinkTelegram: [apiPath, 'user', 'unlink-telegram'].join('/'),
    telegramWebAppAuth: [apiPath, 'user', 'telegram-web-app-auth'].join('/'),
    telegramLinkToken: [apiPath, 'user', 'telegram-link-token'].join('/'),
    getMyGrades: [apiPath, 'user', 'myGrades'].join('/'),
    getUserCard: (id?: number) => [apiPath, 'user', 'card', id ?? ':id'].join('/'),
    changeLang: [apiPath, 'user', 'change-lang'].join('/'),
    removeFavorites: (id?: number) => [apiPath, 'user', 'item', id ?? ':id', 'delete'].join('/'),
    addFavorites: (id?: number) => [apiPath, 'user', 'item', id ?? ':id', 'add'].join('/'),
  },

  // integration
  integration: {
    telegram: {
      webhook: [apiPath, 'telegram', 'webhook'].join('/'),
      webAppScript: [apiPath, 'integration', 'telegram-web-app.js'].join('/'),
      bootstrapLog: [apiPath, 'integration', 'telegram-web-app-bootstrap-log'].join('/'),
    },
    yookassa: {
      webhook: [apiPath, 'payment', 'check'].join('/'),
    },
    gpt: {
      generateDescription: (id?: number) => [apiPath, 'gpt', id ?? ':id', 'generate-description'].join('/'),
      generateDescriptionWithoutItem: [apiPath, 'gpt', 'generate-description'].join('/'),
    },
    cdek: {
      root: [apiPath, 'cdek'].join('/'),
      webhooks: [apiPath, 'cdek', 'webhooks'].join('/'),
    },
    tryOn: {
      create: [apiPath, 'integration', 'try-on'].join('/'),
      rating: [apiPath, 'integration', 'try-on', 'rating'].join('/'),
      upload: [apiPath, 'integration', 'try-on', 'upload'].join('/'),
    },
  },

  // order
  order: {
    updateStatus: (id?: number) => [apiPath, 'order', id ?? ':id', 'update-status'].join('/'),
    findOne: (id?: number) => [apiPath, 'order', id ?? ':id'].join('/'),
    cancel: (id?: number) => [apiPath, 'order', id ?? ':id', 'cancel'].join('/'),
    pay: (id?: number) => [apiPath, 'order', id ?? ':id', 'pay'].join('/'),
    createOne: [apiPath, 'order', 'add'].join('/'),
    getAllOrders: [apiPath, 'order', 'getAll'].join('/'),
    getUserOrders: [apiPath, 'order', 'get-by-user'].join('/'),
  },

  // itemGroup
  itemGroup: {
    findMany: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'group'].join('/'),
    getByCode: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'group', 'get-by-code'].join('/'),
    createOne: [apiPath, 'group', 'add'].join('/'),
    sort: [apiPath, 'group', 'sort'].join('/'),
    updateOne: (id?: number | React.Key) => [apiPath, 'group', id ?? ':id', 'update'].join('/'),
    restoreOne: (id?: number | React.Key) => [apiPath, 'group', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number | React.Key) => [apiPath, 'group', id ?? ':id', 'delete'].join('/'),
  },

  // itemCollections
  itemCollection: {
    findMany: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', 'collection'].join('/'),
    crudItemCollection: (id?: number | React.Key) => [apiPath, 'item', 'collection', id ?? ':id'].join('/'),
    createOne: [apiPath, 'item', 'collection', 'add'].join('/'),
    updateOne: (id?: number | React.Key) => [apiPath, 'collection', id ?? ':id', 'update'].join('/'),
    restoreOne: (id?: number | React.Key) => [apiPath, 'collection', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number | React.Key) => [apiPath, 'collection', id ?? ':id', 'delete'].join('/'),
  },

  // storage
  storage: {
    image: {
      upload: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'image', 'upload'].join('/'),
      deleteOne: (id?: number) => [apiPath, 'image', id ?? ':id'].join('/'),
      removeCoverImage: (id?: number) => [apiPath, 'image', id ?? ':id', 'remove-cover'].join('/'),
      setCoverImage: [apiPath, 'image', 'set-cover'].join('/'),
      getCoverImages: ({ isServer, siteVersion }: ServerClientInterface & { siteVersion?: number; }) => {
        const base = [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'image', 'getAll'].join('/');
        return siteVersion !== undefined ? `${base}?siteVersion=${siteVersion}` : base;
      },
    },
  },

  // item
  item: {
    getList: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', 'list'].join('/'),
    getLinks: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', 'links'].join('/'),
    getByName: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', 'get-by-name'].join('/'),
    getSpecials: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', 'get-special'].join('/'),
    getTopSalesHits: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', 'top-sales-hits'].join('/'),
    getListExcel: [apiPath, 'item', 'list', 'excel'].join('/'),
    bulkOutStock: [apiPath, 'item', 'bulk', 'out-stock'].join('/'),
    bulkOutStockClear: [apiPath, 'item', 'bulk', 'out-stock', 'clear'].join('/'),
    bulkPriceAdjust: [apiPath, 'item', 'bulk', 'price-adjust'].join('/'),
    search: [apiPath, 'item', 'search'].join('/'),
    createOne: [apiPath, 'item', 'add'].join('/'),
    partialUpdateOne: (id?: number) => [apiPath, 'item', id ?? ':id', 'partial-update'].join('/'),
    updateOne: (id?: number) => [apiPath, 'item', id ?? ':id', 'update'].join('/'),
    restoreOne: (id?: number) => [apiPath, 'item', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number) => [apiPath, 'item', id ?? ':id', 'delete'].join('/'),
    getHistory: (id?: number) => [apiPath, 'item', id ?? ':id', 'history'].join('/'),
    publishToTelegram: (id?: number) => [apiPath, 'item', id ?? ':id', 'publish'].join('/'),
    yookassaInvoice: (id?: number) => [apiPath, 'item', id ?? ':id', 'yookassa-invoice'].join('/'),
    getGrades: ({ id, isServer }: ServerClientInterface & { id?: number }) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', id ?? ':id', 'grades'].join('/'),
    getCacheInfo: [apiPath, 'item', 'cache-info'].join('/'),
    synchronizationCache: [apiPath, 'item', 'synchronization-cache'].join('/'),
    getStatistics: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'item', 'statistics'].join('/'),
  },

  // cart
  cart: {
    findMany: [apiPath, 'cart', 'getAll'].join('/'),
    createOne: [apiPath, 'cart', 'add'].join('/'),
    deleteMany: [apiPath, 'cart', 'delete-all'].join('/'),
    incrementOne: (id?: string) => [apiPath, 'cart', id ?? ':id', 'increment'].join('/'),
    decrementOne: (id?: string) => [apiPath, 'cart', id ?? ':id', 'decrement'].join('/'),
    deleteOne: (id?: string) => [apiPath, 'cart', id ?? ':id', 'delete'].join('/'),
  },

  // comment
  comment: {
    createOne: [apiPath, 'comment', 'add'].join('/'),
    deleteOne: (id?: number) => [apiPath, 'comment', id ?? ':id', 'delete'].join('/'),
  },

  // kit
  kit: {
    findForItems: [apiPath, 'kit', 'for-items'].join('/'),
    findCalculationRules: [apiPath, 'kit', 'calculation-rules'].join('/'),
    findTree: [apiPath, 'kit', 'tree'].join('/'),
    createOne: [apiPath, 'kit', 'add'].join('/'),
    findOne: (id?: number) => [apiPath, 'kit', id ?? ':id'].join('/'),
    findMany: [apiPath, 'kit', 'getAll'].join('/'),
    updateOne: (id?: number) => [apiPath, 'kit', id ?? ':id', 'update'].join('/'),
    restoreOne: (id?: number) => [apiPath, 'kit', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number) => [apiPath, 'kit', id ?? ':id', 'delete'].join('/'),
  },

  // promotional
  promotional: {
    createOne: [apiPath, 'promotional', 'add'].join('/'),
    findOneByName: [apiPath, 'promotional', 'get-by-name'].join('/'),
    findOne: (id?: number) => [apiPath, 'promotional', id ?? ':id'].join('/'),
    findMany: [apiPath, 'promotional', 'getAll'].join('/'),
    updateOne: (id?: number) => [apiPath, 'promotional', id ?? ':id', 'update'].join('/'),
    restoreOne: (id?: number) => [apiPath, 'promotional', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number) => [apiPath, 'promotional', id ?? ':id', 'delete'].join('/'),
  },

  // composition
  composition: {
    createOne: [apiPath, 'composition', 'add'].join('/'),
    findMany: [apiPath, 'composition', 'getAll'].join('/'),
    findOne: (id?: number) => [apiPath, 'composition', id ?? ':id'].join('/'),
    updateOne: (id?: number) => [apiPath, 'composition', id ?? ':id', 'update'].join('/'),
    restoreOne: (id?: number) => [apiPath, 'composition', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number) => [apiPath, 'composition', id ?? ':id', 'delete'].join('/'),
  },

  // color
  color: {
    createOne: [apiPath, 'color', 'add'].join('/'),
    findOne: (id?: number) => [apiPath, 'color', id ?? ':id'].join('/'),
    findMany: [apiPath, 'color', 'getAll'].join('/'),
    updateOne: (id?: number) => [apiPath, 'color', id ?? ':id', 'update'].join('/'),
    restoreOne: (id?: number) => [apiPath, 'color', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number) => [apiPath, 'color', id ?? ':id', 'delete'].join('/'),
  },

  // banner
  banner: {
    findMany: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'banner'].join('/'),
    createOne: [apiPath, 'banner'].join('/'),
    updateOne: (id?: number | React.Key) => [apiPath, 'banner', id ?? ':id'].join('/'),
    restoreOne: (id?: number | React.Key) => [apiPath, 'banner', id ?? ':id', 'restore'].join('/'),
    deleteOne: (id?: number | React.Key) => [apiPath, 'banner', id ?? ':id'].join('/'),
    reorder: [apiPath, 'banner', 'reorder'].join('/'),
  },

  // deferred publications
  deferredPublication: {
    item: {
      createOne: [apiPath, 'deferred-publication', 'item', 'add'].join('/'),
      findOne: (id?: number) => [apiPath, 'deferred-publication', 'item', id ?? ':id'].join('/'),
      findMany: [apiPath, 'deferred-publication', 'item', 'getAll'].join('/'),
      updateOne: (id?: number) => [apiPath, 'deferred-publication', 'item', id ?? ':id', 'update'].join('/'),
      restoreOne: (id?: number) => [apiPath, 'deferred-publication', 'item', id ?? ':id', 'restore'].join('/'),
      deleteOne: (id?: number) => [apiPath, 'deferred-publication', 'item', id ?? ':id', 'delete'].join('/'),
    },
    telegram: {
      createOne: [apiPath, 'deferred-publication', 'telegram', 'add'].join('/'),
      findOne: (id?: number) => [apiPath, 'deferred-publication', 'telegram', id ?? ':id'].join('/'),
      findMany: [apiPath, 'deferred-publication', 'telegram', 'getAll'].join('/'),
      updateOne: (id?: number) => [apiPath, 'deferred-publication', 'telegram', id ?? ':id', 'update'].join('/'),
      restoreOne: (id?: number) => [apiPath, 'deferred-publication', 'telegram', id ?? ':id', 'restore'].join('/'),
      deleteOne: (id?: number) => [apiPath, 'deferred-publication', 'telegram', id ?? ':id', 'delete'].join('/'),
    },
  },

  // settings
  settings: {
    getSettings: ({ isServer }: ServerClientInterface) => [...(isServer ? [apiPath] : [serverHost, apiPath.slice(1)]), 'settings'].join('/'),
    updateSiteVersion: [apiPath, 'settings', 'site-version'].join('/'),
    updatePickupSiteSettings: [apiPath, 'settings', 'pickup'].join('/'),
    updateHomeHeroSettings: [apiPath, 'settings', 'home-hero'].join('/'),
    updateBestsellersSiteSettings: [apiPath, 'settings', 'bestsellers'].join('/'),
  },

  // grade
  grade: {
    createOne: (id?: number) => [apiPath, 'order-position', id ?? ':id', 'grade', 'add'].join('/'),
    deleteOne: (id?: number) => [apiPath, 'grade', id ?? ':id', 'delete'].join('/'),
    restoreOne: (id?: number) => [apiPath, 'grade', id ?? ':id', 'restore'].join('/'),
    accept: (id?: number) => [apiPath, 'grade', id ?? ':id', 'accept'].join('/'),
    getUnchekedGrades: [apiPath, 'grade', 'getAll'].join('/'),
  },

  // delivery
  delivery: {
    findMany: [apiPath, 'delivery', 'findMany'].join('/'),
  },

  // reports
  reports: {
    cart: [apiPath, 'reports', 'cart'].join('/'),
    message: [apiPath, 'reports', 'message'].join('/'),
    users: [apiPath, 'reports', 'user', 'list'].join('/'),
    metrica: [apiPath, 'reports', 'metrica'].join('/'),
    sales: [apiPath, 'reports', 'sales'].join('/'),
    tryOn: [apiPath, 'reports', 'try-on'].join('/'),
    tryOnAnalytics: [apiPath, 'reports', 'try-on', 'analytics'].join('/'),
  },
} as const;
