#!/bin/sh
set -eu

if [ "$#" -lt 1 ]; then
    echo "Usage: $0 [ssh-options] root@router" >&2
    exit 2
fi

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
package_file=$(python3 "$project_dir/build.py")
package_name=$(basename "$package_file")

ssh "$@" "
    set -e
    workdir=\$(mktemp -d /tmp/maofan-package.XXXXXX)
    trap 'rm -rf \"\$workdir\"' EXIT
    cat > \"\$workdir/$package_name\"
    apk --allow-untrusted verify \"\$workdir/$package_name\"
    apk add --allow-untrusted \"\$workdir/$package_name\"
    apk list --installed luci-app-maofan-oect
    ubus list maofan
" < "$package_file"
