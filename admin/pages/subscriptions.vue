<script lang="ts" setup>
definePageMeta({
    layout: "admin",
    middleware: "auth"
})

const route = useRoute()
const {notify} = useToast()
const {items, total, page, pageCount, truncated, loading, fetch, setQuery} = usePagedList("/api/subscriptions", ["status", "source"])

const statuses = ["APPROVAL_PENDING", "APPROVED", "TRIAL", "ACTIVE", "SUSPENDED", "CANCELLED", "EXPIRED"]
const sources = ["amex", "friend", "github", "paddle", "paypal", "revolut", "traderepublic"]

const search = computed(() => (route.query.search as string) || "")
const editing = ref<any>(null)
const editOpen = ref(false)
const syncing = ref("")

const subscriptionDetails = (sub: any) => [sub.source, sub.customerId].filter(Boolean).join(" · ")

const openEdit = (sub: any) => {
    editing.value = sub
    editOpen.value = true
}

// Check the Paddle customer against the subscription user, and fix the mismatch if needed.
// The Paddle API is only called when the button is clicked, to avoid hitting it for every row.
const syncPaddleCustomer = async (sub: any) => {
    let check: any
    syncing.value = sub.id

    try {
        check = await api("/api/subscriptions/paddle-customer", {query: {id: sub.id}})
    } catch (ex) {
        notify(`Failed to check the Paddle customer: ${errorMessage(ex)}`, "error")
        syncing.value = ""
        return
    }

    try {
        if (!check.mismatch) {
            notify(`Paddle customer ${check.customerId} and subscription ${check.id} are in sync (user ${check.customerUserId || "none"})`, "info")
            return
        }

        const current = check.userId && check.userId != "notfound" ? check.userId : "none"
        const userId = prompt(`Paddle customer ${check.customerId} is set to user ${check.customerUserId || "none"}, but subscription ${check.id} belongs to user ${current}.\nEnter the correct user ID:`)?.trim()
        if (!userId) return
        if (!/^\d+$/.test(userId)) {
            notify("Invalid user ID", "error")
            return
        }
        if (!confirm(`Set the user of subscription ${sub.id} and Paddle customer ${check.customerId} to ${userId}?`)) return

        await api("/api/subscriptions/paddle-customer", {method: "POST", body: {id: sub.id, userId: userId}})
        notify("Paddle customer and subscription updated")
        fetch()
    } catch (ex) {
        notify(`Failed to change the user: ${errorMessage(ex)}`, "error")
    } finally {
        syncing.value = ""
    }
}
</script>

<template>
    <div>
        <v-card>
            <div class="d-flex flex-wrap ga-2 pa-3">
                <SearchField class="toolbar-search" placeholder="Subscription ID, source, user ID or price" />
                <v-select :model-value="route.query.status || null" :items="statuses" :disabled="!!search" label="Status" density="compact" clearable hide-details class="toolbar-select" @update:model-value="setQuery({status: $event})"></v-select>
                <v-select :model-value="route.query.source || null" :items="sources" :disabled="!!search" label="Source" density="compact" clearable hide-details class="toolbar-select" @update:model-value="setQuery({source: $event})"></v-select>
                <v-btn icon="mdi-refresh" variant="text" :loading="loading" aria-label="Refresh" @click="fetch"></v-btn>
            </div>
            <v-progress-linear :active="loading" indeterminate color="primary"></v-progress-linear>
            <v-divider></v-divider>

            <v-table hover density="compact" class="subscriptions-table">
                <thead>
                    <tr>
                        <th>Subscription</th>
                        <th class="d-none d-sm-table-cell">User</th>
                        <th class="col-status d-none d-sm-table-cell">Status</th>
                        <th class="col-price d-none d-md-table-cell">Price</th>
                        <th class="col-payment d-none d-lg-table-cell">Last / next</th>
                        <th class="col-expiry d-none d-lg-table-cell">Expiry</th>
                        <th class="col-updated d-none d-xl-table-cell">Updated</th>
                        <th class="col-actions"></th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="sub in items" :key="sub.id">
                        <td>
                            <div class="font-weight-medium text-truncate" :title="sub.id">{{ sub.id }}</div>
                            <div class="text-body-small text-medium-emphasis text-truncate" :title="subscriptionDetails(sub)">{{ subscriptionDetails(sub) }}</div>
                            <div class="mobile-subscription-details d-sm-none">
                                <v-chip :color="statusColor(sub.status)" size="x-small" variant="tonal" label>{{ sub.status }}</v-chip>
                                <UserLink :user-id="sub.userId" :user="sub.user" class="mobile-user-link" />
                            </div>
                        </td>
                        <td class="cell-user d-none d-sm-table-cell"><UserLink :user-id="sub.userId" :user="sub.user" /></td>
                        <td class="d-none d-sm-table-cell">
                            <v-chip :color="statusColor(sub.status)" size="x-small" variant="tonal" label>{{ sub.status }}</v-chip>
                        </td>
                        <td class="d-none d-md-table-cell text-no-wrap">
                            {{ sub.price ? `${sub.price} ${sub.currency || "USD"}` : "-" }}
                        </td>
                        <td class="d-none d-lg-table-cell text-no-wrap">
                            <div>{{ formatDate(sub.dateLastPayment, false) }}</div>
                            <div class="text-body-small text-medium-emphasis">{{ formatDate(sub.dateNextPayment, false) }}</div>
                        </td>
                        <td class="d-none d-lg-table-cell text-no-wrap">{{ formatDate(sub.dateExpiry, false) }}</td>
                        <td class="d-none d-xl-table-cell text-truncate" :title="formatDate(sub.dateUpdated)">{{ fromNow(sub.dateUpdated) }}</td>
                        <td class="cell-actions text-right text-no-wrap">
                            <v-btn
                                v-if="sub.source == 'paddle' && sub.customerId"
                                icon="mdi-account-sync-outline"
                                size="small"
                                variant="text"
                                :loading="syncing == sub.id"
                                title="Check the Paddle customer user ID against the subscription"
                                aria-label="Sync Paddle customer"
                                @click="syncPaddleCustomer(sub)"
                            ></v-btn>
                            <v-btn icon="mdi-pencil" size="small" variant="tonal" color="primary" class="d-sm-none" aria-label="Edit subscription" @click="openEdit(sub)"></v-btn>
                            <v-btn size="small" variant="tonal" color="primary" class="d-none d-sm-inline-flex" @click="openEdit(sub)">Edit</v-btn>
                        </td>
                    </tr>
                    <tr v-if="!loading && !items.length">
                        <td colspan="8" class="text-center text-medium-emphasis py-8">No subscriptions found.</td>
                    </tr>
                </tbody>
            </v-table>

            <v-divider></v-divider>
            <ListPager :page="page" :page-count="pageCount" :total="total" :truncated="truncated" @change="setQuery({page: $event})" />
        </v-card>

        <SubscriptionDialog v-model="editOpen" :subscription="editing" @saved="fetch" />
    </div>
</template>

<style lang="scss" scoped>
.toolbar-search {
    flex: 1 1 280px;
}

.toolbar-select {
    flex: 0 1 200px;
    min-width: 160px;
}

.subscriptions-table :deep(table) {
    table-layout: fixed;
    width: 100%;
}

.col-actions {
    width: 6rem;
}

.cell-actions {
    padding-inline: 4px !important;
}

.mobile-user-link {
    flex: 1 1 auto;
    min-width: 0;
}

@media (max-width: 599.98px) {
    .mobile-subscription-details {
        align-items: flex-start;
        display: flex;
        flex-direction: column;
        gap: 2px;
        margin-top: 4px;
        min-width: 0;
    }
}

@media (min-width: 600px) {
    .col-status {
        width: 9.5rem;
    }

    .col-actions {
        width: 7rem;
    }
}

@media (min-width: 840px) {
    .col-price {
        width: 7rem;
    }

    .col-payment {
        width: 7rem;
    }

    .col-expiry {
        width: 7rem;
    }

    .col-updated {
        width: 9rem;
    }
}
</style>
