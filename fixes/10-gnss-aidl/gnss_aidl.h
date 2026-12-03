// SPDX-License-Identifier: Apache-2.0

/*
 * Backend for the AIDL android.hardware.gnss.IGnss, behind the same seam as the
 * HIDL one in gnss_binder.c. gnss_binder.c owns the public API and hands every
 * call here while this backend is the one that bound; see the note at the top
 * of gnss_aidl.c.
 */

#ifndef _GNSS_AIDL_H_
#define _GNSS_AIDL_H_

#include "gnss_binder.h"

G_BEGIN_DECLS

/*
 * Binds android.hardware.gnss.IGnss/default on /dev/binder and registers the
 * callback object. Returns false when there is no such service, which is the
 * normal outcome on a HAL that is still HIDL.
 */
bool gnss_aidl_init(const gnss_binder_callbacks *callbacks, void *user_data);

/* True once bound, until cleanup. A HAL that died stays "active" so that the
 * next init() rebinds instead of falling through to the HIDL lookup. */
bool gnss_aidl_active(void);

bool gnss_aidl_start(void);
bool gnss_aidl_stop(void);
bool gnss_aidl_set_position_mode(uint32_t mode, uint32_t recurrence,
                                 uint32_t min_interval_ms,
                                 uint32_t preferred_accuracy_m,
                                 uint32_t preferred_time_ms);
bool gnss_aidl_inject_time(int64_t time_ms, int64_t time_reference_ms,
                           int32_t uncertainty_ms);
bool gnss_aidl_inject_location(double latitude, double longitude,
                               float accuracy_m);
void gnss_aidl_delete_aiding_data(uint32_t flags);

/* "android.hardware.gnss.IGnss/default (AIDL v3)", or NULL when not bound. */
const char *gnss_aidl_provider_name(void);

void gnss_aidl_cleanup(void);

G_END_DECLS

#endif /* _GNSS_AIDL_H_ */
