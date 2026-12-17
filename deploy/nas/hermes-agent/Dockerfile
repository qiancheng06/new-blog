# syntax=docker/dockerfile:1.7
ARG HERMES_BASE_IMAGE=nousresearch/hermes-agent:v0.21.6@sha256:55e192fba0cd4fde61142abbff5adeacff40efdb482ccd0ff877924bd274f909
FROM ${HERMES_BASE_IMAGE}

# s6 runs cont-init.d scripts after bootstrapping /opt/data and before it
# restores any gateway profile, so these restrictions are active before the
# API can accept a request on every container start.
COPY --chmod=0755 persona-hardening.sh /etc/cont-init.d/01z-persona-hardening
