#!/bin/bash
# Shared 20 Mbps Lighthouse uplink. Only shape egress on this interface.
set -euo pipefail
dev=${DEVICE:-eth0}
total=${RATE_KBIT:-18600}
admin=1000
web=$((total * 20 / 31))
other=$((total - admin - web))
((other > 0))
root=$(tc qdisc show dev "$dev" | awk '/ root /{print $2,$3}')
if [[ ${1:-} == stop ]]; then
    if [[ $root == 'htb 1a:' ]]; then
        tc qdisc del dev "$dev" root
        for queue in /sys/class/net/"$dev"/queues/tx-*; do
            tc qdisc replace dev "$dev" parent ":$(printf '%x' "$((${queue##*-}+1))")" fq_codel
        done
    fi
    exit 0
fi
[[ $root == 'mq 0:' || $root == 'htb 1a:' ]] || { echo "Unexpected queue $root"; exit 1; }
trap 'bash "$0" stop' ERR
tc qdisc replace dev "$dev" root handle 1a: htb default 30
tc class replace dev "$dev" parent 1a: classid 1a:1 htb rate "${total}kbit" burst 24k
add_class() {
    tc class replace dev "$dev" parent 1a:1 classid "1a:$1" htb rate "${2}kbit" \
        ceil "${total}kbit" prio "$3" quantum 15140 burst 16k cburst 24k
    tc qdisc replace dev "$dev" parent "1a:$1" handle "$1:" fq_codel
}
add_class 10 "$admin" 0
add_class 20 "$web" 1
add_class 30 "$other" 2
pref=10
for family in ip ipv6; do
    for pair in tcp:22 tcp:443 tcp:80 udp:443; do
        class=20
        if [[ $pair == tcp:22 ]]; then class=10; fi
        tc filter replace dev "$dev" parent 1a: protocol "$family" pref "$pref" \
            flower ip_proto "${pair%:*}" src_port "${pair#*:}" classid "1a:$class"
        pref=$((pref+1))
    done
done
